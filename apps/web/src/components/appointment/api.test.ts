import type { components, paths } from '@nantiangong/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../../lib/api/errors'
import {
  createAppointment,
  fetchBookableServices,
  fetchSlots,
  isServiceUnavailable,
  publicBookingKeys,
  toBookableServices,
} from './api'

/*
 * 公開預約的 API 包裝：服務清單只留開放預約的項目、時段狀態與剩餘名額的轉換與排序、
 * 送出申請時帶防重 key（Idempotency-Key），以及「服務已無法預約」的判斷。
 * 瀏覽器 API client 以同一套 openapi-fetch 建立、接到假的 fetch，驗證實際送出的請求與回應轉換。
 */

type Schemas = components['schemas']

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())

vi.mock('../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return { apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }) }
})

afterEach(() => {
  fetchMock.mockReset()
})

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function lastRequest(): Request {
  const request = fetchMock.mock.calls.at(-1)?.[0]
  if (!request) throw new Error('沒有送出請求')
  return request
}

function service(patch: Partial<Schemas['PublicServiceSummaryDto']> = {}, booking: Partial<Schemas['PublicServiceBookingDto']> = {}) {
  return {
    id: 'content-1',
    slug: 'buyun-jigai',
    name: '補運祭改',
    mark: '運',
    tagline: '消災解厄',
    image: null,
    sortOrder: 1,
    ...patch,
    booking: { serviceId: 'svc-1', enabled: true, specialDateOnly: false, allowMultiSlot: false, ...booking },
  } satisfies Schemas['PublicServiceSummaryDto']
}

function publicSlot(patch: Partial<Schemas['PublicSlotDto']>): Schemas['PublicSlotDto'] {
  return {
    id: 'slot',
    date: '2026-12-20',
    startTime: '10:00',
    endTime: '11:00',
    startsAt: '2026-12-20T02:00:00.000Z',
    endsAt: '2026-12-20T03:00:00.000Z',
    remaining: 1,
    status: 'AVAILABLE',
    ...patch,
  }
}

describe('toBookableServices（可線上預約的服務）', () => {
  it('只保留開放預約的服務，並帶出預約服務 id 與連續時段設定', () => {
    const result = toBookableServices([
      service({ slug: 'buyun-jigai' }, { serviceId: 'svc-1', allowMultiSlot: true, specialDateOnly: true }),
      service({ slug: 'closed', name: '暫停中' }, { serviceId: 'svc-2', enabled: false }),
    ])
    expect(result).toEqual([
      {
        serviceId: 'svc-1',
        slug: 'buyun-jigai',
        name: '補運祭改',
        mark: '運',
        tagline: '消災解厄',
        specialDateOnly: true,
        allowMultiSlot: true,
      },
    ])
  })

  it('沒有任何開放預約的服務時回傳空清單', () => {
    expect(toBookableServices([service({}, { enabled: false })])).toEqual([])
  })
})

describe('fetchBookableServices', () => {
  it('向公開服務 API 取得清單後只留開放預約的服務', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: [service(), service({ slug: 'off' }, { serviceId: 'svc-x', enabled: false })] }))
    const result = await fetchBookableServices()
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/public/services')
    expect(result.map((s) => s.serviceId)).toEqual(['svc-1'])
  })
})

describe('fetchSlots（公開時段）', () => {
  it('以 serviceId 查詢，並依日期、開始時間排序', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        data: {
          serviceId: 'svc-1',
          window: { from: '2026-12-13', to: '2027-02-10' },
          slots: [
            publicSlot({ id: 'b', date: '2026-12-21', startTime: '09:00' }),
            publicSlot({ id: 'c', date: '2026-12-20', startTime: '14:00' }),
            publicSlot({ id: 'a', date: '2026-12-20', startTime: '10:00' }),
          ],
        },
      }),
    )
    const slots = await fetchSlots('svc-1')
    const url = new URL(lastRequest().url)
    expect(url.pathname).toBe('/api/v1/slots')
    expect(url.searchParams.get('serviceId')).toBe('svc-1')
    expect(slots.map((s) => s.id)).toEqual(['a', 'c', 'b'])
  })

  it('狀態轉成畫面用的值；暫停受理的時段名額一律為 0，名額不會是負數', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        data: {
          serviceId: 'svc-1',
          window: { from: '2026-12-13', to: '2027-02-10' },
          slots: [
            publicSlot({ id: 'open', startTime: '09:00', remaining: 2, status: 'AVAILABLE' }),
            publicSlot({ id: 'full', startTime: '10:00', remaining: -1, status: 'FULL' }),
            publicSlot({ id: 'closed', startTime: '11:00', remaining: 3, status: 'CLOSED' }),
          ],
        },
      }),
    )
    const slots = await fetchSlots('svc-1')
    expect(slots.map((s) => [s.id, s.state, s.remaining])).toEqual([
      ['open', 'available', 2],
      ['full', 'full', 0],
      ['closed', 'closed', 0],
    ])
    expect(slots[0]).toMatchObject({ date: '2026-12-20', start: '09:00', end: '11:00', startsAt: '2026-12-20T02:00:00.000Z' })
  })

  it('服務已停止預約時，錯誤可被辨識為「需改選服務」', async () => {
    fetchMock.mockResolvedValue(jsonResponse(409, { error: { code: 'SERVICE_UNAVAILABLE', message: '服務暫停預約', requestId: 'r1' } }))
    const error: unknown = await fetchSlots('svc-1').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect(isServiceUnavailable(error)).toBe(true)
  })
})

describe('createAppointment（送出申請）', () => {
  const receipt = {
    reference: 'NT261220-7K3QM',
    status: 'PENDING',
    serviceName: '補運祭改',
    date: '2026-12-20',
    startTime: '10:00',
    endTime: '12:00',
    startsAt: '2026-12-20T02:00:00.000Z',
    endsAt: '2026-12-20T04:00:00.000Z',
  } satisfies Schemas['AppointmentReceiptDto']

  it('POST /appointments，帶 Idempotency-Key 標頭與申請內容', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { data: receipt }))
    const payload = { serviceId: 'svc-1', slotId: 'slot-1', slotCount: 2, participantName: '王小明', phone: '0912345678' }
    await createAppointment(payload, 'key-123')

    const request = lastRequest()
    expect(request.method).toBe('POST')
    expect(new URL(request.url).pathname).toBe('/api/v1/appointments')
    expect(request.headers.get('Idempotency-Key')).toBe('key-123')
    expect(JSON.parse(await request.text())).toEqual(payload)
  })

  it('回執只含編號、狀態、服務與時間；時段數沿用送出的 slotCount', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { data: receipt }))
    const result = await createAppointment(
      { serviceId: 'svc-1', slotId: 'slot-1', slotCount: 2, participantName: '王小明', phone: '0912345678' },
      'key-1',
    )
    expect(result).toEqual({
      reference: 'NT261220-7K3QM',
      status: 'PENDING',
      serviceName: '補運祭改',
      date: '2026-12-20',
      start: '10:00',
      end: '12:00',
      startsAt: '2026-12-20T02:00:00.000Z',
      endsAt: '2026-12-20T04:00:00.000Z',
      slotCount: 2,
    })
  })

  it('單一時段的申請不送 slotCount，回執的時段數為 1', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { data: receipt }))
    const result = await createAppointment({ serviceId: 'svc-1', slotId: 'slot-1', participantName: '王小明', phone: '0912345678' }, 'key-1')
    expect(JSON.parse(await lastRequest().text())).not.toHaveProperty('slotCount')
    expect(result.slotCount).toBe(1)
  })

  it('名額已滿時丟出帶有錯誤代碼的 ApiError，由頁面帶回時段步驟', async () => {
    fetchMock.mockResolvedValue(jsonResponse(409, { error: { code: 'SLOT_FULL', message: '名額已滿', requestId: 'r2' } }))
    await expect(
      createAppointment({ serviceId: 'svc-1', slotId: 'slot-1', participantName: '王小明', phone: '0912345678' }, 'key-1'),
    ).rejects.toMatchObject({ status: 409, code: 'SLOT_FULL', requestId: 'r2' })
  })

  it('網路中斷時丟出 NetworkError（頁面據此提示可用同一個 key 重送）', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    await expect(
      createAppointment({ serviceId: 'svc-1', slotId: 'slot-1', participantName: '王小明', phone: '0912345678' }, 'key-1'),
    ).rejects.toBeInstanceOf(NetworkError)
  })
})

describe('isServiceUnavailable', () => {
  it('服務暫停預約或已不存在（下架）時為 true', () => {
    expect(isServiceUnavailable(new ApiError({ status: 409, code: 'SERVICE_UNAVAILABLE', message: '' }))).toBe(true)
    expect(isServiceUnavailable(new ApiError({ status: 404, code: 'NOT_FOUND', message: '' }))).toBe(true)
  })

  it('名額、驗證與非 API 錯誤都不是「服務無法預約」', () => {
    expect(isServiceUnavailable(new ApiError({ status: 409, code: 'SLOT_FULL', message: '' }))).toBe(false)
    expect(isServiceUnavailable(new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: '' }))).toBe(false)
    expect(isServiceUnavailable(new NetworkError(new TypeError('x')))).toBe(false)
    expect(isServiceUnavailable(new Error('SERVICE_UNAVAILABLE'))).toBe(false)
  })
})

describe('publicBookingKeys', () => {
  it('不同服務的時段使用不同的快取 key，換服務不會沿用別的服務的名額', () => {
    expect(publicBookingKeys.slots('svc-1')).not.toEqual(publicBookingKeys.slots('svc-2'))
    expect(publicBookingKeys.slots('svc-1').slice(0, 3)).toEqual(['public', 'booking', 'slots'])
  })
})
