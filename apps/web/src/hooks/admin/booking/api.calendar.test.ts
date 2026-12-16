import type { paths } from '@nantiangong/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../lib/api/errors'
import {
  batchCreateSlots,
  bulkDeleteSlots,
  createInternalSchedule,
  deleteInternalSchedule,
  deleteSlot,
  fetchInternalSchedule,
  fetchInternalSchedules,
  updateInternalSchedule,
} from './api'

/*
 * 時段行事曆用到的 API：刪除時段（帶版本）、一次刪除多個（復原新增）、快速排一天、內部行程。
 * 瀏覽器 API client 以同一套 openapi-fetch 建立、接到假的 fetch，驗證實際送出的請求。
 */

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())

vi.mock('../../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return { apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }) }
})

afterEach(() => fetchMock.mockReset())

function respond(status: number, body?: unknown) {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      body === undefined ? new Response(null, { status }) : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
    ),
  )
}

function lastRequest(): Request {
  const request = fetchMock.mock.calls.at(-1)?.[0]
  if (!request) throw new Error('沒有送出請求')
  return request
}

const SCHEDULE = {
  id: 'n-1',
  title: '道長外出',
  note: null,
  allDay: false,
  date: '2026-12-18',
  startTime: '13:00',
  endTime: '17:00',
  startsAt: '2026-12-18T05:00:00.000Z',
  endsAt: '2026-12-18T09:00:00.000Z',
  version: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}

describe('時段：刪除與快速排一天', () => {
  it('deleteSlot：DELETE 帶 expectedVersion，204 沒有內容', async () => {
    respond(204)
    await expect(deleteSlot('s-1', 3)).resolves.toBeUndefined()
    const request = lastRequest()
    expect(request.method).toBe('DELETE')
    expect(request.url).toBe('http://web.test/api/v1/admin/slots/s-1?expectedVersion=3')
  })

  it('deleteSlot：有預約紀錄時丟出 SLOT_IN_USE', async () => {
    respond(409, { error: { code: 'SLOT_IN_USE', message: '此時段有預約紀錄，不能刪除；可以改為關閉' } })
    await expect(deleteSlot('s-1', 3)).rejects.toMatchObject({ code: 'SLOT_IN_USE' })
    await expect(deleteSlot('s-1', 3)).rejects.toBeInstanceOf(ApiError)
  })

  it('bulkDeleteSlots：送出 slotIds，回傳刪除與略過的清單', async () => {
    const result = { deletedIds: ['a'], skipped: [{ id: 'b', reason: 'IN_USE', message: '此時段有預約紀錄，不能刪除；可以改為關閉' }] }
    respond(200, { data: result })
    await expect(bulkDeleteSlots(['a', 'b'])).resolves.toEqual(result)
    expect(lastRequest().url).toBe('http://web.test/api/v1/admin/slots/bulk-delete')
    expect(await lastRequest().json()).toEqual({ slotIds: ['a', 'b'] })
  })

  it('batchCreateSlots：原樣送出設定（含 dryRun）', async () => {
    const result = { dryRun: true, items: [], okCount: 0, failedCount: 0 }
    respond(200, { data: result })
    const input = {
      date: '2026-12-18',
      items: [{ startTime: '09:00', endTime: '10:00' }],
      capacity: 2,
      isOpen: true,
      serviceIds: ['svc-a'],
      internalNote: null,
      dryRun: true,
    }
    await expect(batchCreateSlots(input)).resolves.toEqual(result)
    expect(lastRequest().method).toBe('POST')
    expect(lastRequest().url).toBe('http://web.test/api/v1/admin/slots/batch')
    expect(await lastRequest().json()).toEqual(input)
  })
})

describe('內部行程', () => {
  it('列表帶 from／to', async () => {
    respond(200, { data: [SCHEDULE] })
    await expect(fetchInternalSchedules({ from: '2026-11-29', to: '2027-01-02' })).resolves.toEqual([SCHEDULE])
    expect(lastRequest().url).toBe('http://web.test/api/v1/admin/internal-schedules?from=2026-11-29&to=2027-01-02')
  })

  it('取得、新增、修改、刪除', async () => {
    respond(200, { data: SCHEDULE })
    await expect(fetchInternalSchedule('n-1')).resolves.toEqual(SCHEDULE)
    expect(lastRequest().url).toBe('http://web.test/api/v1/admin/internal-schedules/n-1')

    respond(201, { data: SCHEDULE })
    const create = { title: '道長外出', note: null, date: '2026-12-18', allDay: false, startTime: '13:00', endTime: '17:00' }
    await expect(createInternalSchedule(create)).resolves.toEqual(SCHEDULE)
    expect(lastRequest().method).toBe('POST')
    expect(await lastRequest().json()).toEqual(create)

    respond(200, { data: { ...SCHEDULE, version: 2, allDay: true } })
    await updateInternalSchedule('n-1', { expectedVersion: 1, allDay: true })
    expect(lastRequest().method).toBe('PATCH')
    expect(lastRequest().url).toBe('http://web.test/api/v1/admin/internal-schedules/n-1')
    expect(await lastRequest().json()).toEqual({ expectedVersion: 1, allDay: true })

    respond(204)
    await expect(deleteInternalSchedule('n-1', 2)).resolves.toBeUndefined()
    expect(lastRequest().method).toBe('DELETE')
    expect(lastRequest().url).toBe('http://web.test/api/v1/admin/internal-schedules/n-1?expectedVersion=2')
  })
})
