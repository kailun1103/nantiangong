import type { paths } from '@nantiangong/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../lib/api/errors'
import {
  changeAppointmentStatus,
  exportAppointmentsCsv,
  fetchAppointments,
  fetchSlots,
  rescheduleAppointment,
  toAppointmentQuery,
  updateAppointmentNotes,
} from './api'

/*
 * 後台預約 API：
 * - 網址查詢字串（使用者可任意修改）轉成 API 接受的查詢參數，無效值直接忽略；
 * - 變更類請求帶 expectedVersion（避免覆寫別人的處理），選填文字空白時送 null；
 * - 匯出沿用列表的篩選與排序，但不分頁。
 * 瀏覽器 API client 以同一套 openapi-fetch 建立、接到假的 fetch，驗證實際送出的請求。
 */

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())
const fetchFileMock = vi.hoisted(() => vi.fn())

vi.mock('../../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return { apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }) }
})

vi.mock('../../../components/admin/booking/downloadFile', () => ({ fetchFile: fetchFileMock }))

afterEach(() => {
  fetchMock.mockReset()
  fetchFileMock.mockReset()
})

function respond(status: number, body: unknown) {
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })),
  )
}

function lastRequest(): Request {
  const request = fetchMock.mock.calls.at(-1)?.[0]
  if (!request) throw new Error('沒有送出請求')
  return request
}

async function lastBody(): Promise<unknown> {
  return JSON.parse(await lastRequest().text())
}

describe('toAppointmentQuery（網址參數 → API 查詢）', () => {
  it('有效的篩選、排序與分頁原樣帶入（去除前後空白）', () => {
    expect(
      toAppointmentQuery({
        page: '2',
        pageSize: 50,
        from: '2026-12-01',
        to: ' 2026-12-31 ',
        status: 'PENDING',
        serviceId: 'svc-1',
        q: ' 王小明 ',
        overdue: 'true',
        sort: 'createdAt',
        order: 'desc',
      }),
    ).toEqual({
      page: 2,
      pageSize: 50,
      from: '2026-12-01',
      to: '2026-12-31',
      status: 'PENDING',
      serviceId: 'svc-1',
      q: '王小明',
      overdue: true,
      sort: 'createdAt',
      order: 'desc',
    })
  })

  it('無效值直接忽略，不送出（避免整頁變成錯誤）', () => {
    expect(
      toAppointmentQuery({
        page: '0',
        pageSize: '1.5',
        from: '2026/12/01',
        to: 'tomorrow',
        status: 'DELETED',
        serviceId: '  ',
        q: '',
        overdue: 'yes',
        sort: 'participantName',
        order: 'random',
      }),
    ).toEqual({})
    expect(toAppointmentQuery({ page: 'abc' })).toEqual({})
  })

  it('搜尋文字最多 50 字', () => {
    expect(toAppointmentQuery({ q: '王'.repeat(80) }).q).toBe('王'.repeat(50))
  })
})

describe('請求內容', () => {
  it('列表：查詢參數經過整理後送出，回傳資料與分頁資訊', async () => {
    respond(200, { data: [], meta: { page: 1, pageSize: 20, total: 0 } })
    const result = await fetchAppointments({ status: 'CONFIRMED', sort: 'bogus', page: '1' })
    const url = new URL(lastRequest().url)
    expect(url.pathname).toBe('/api/v1/admin/appointments')
    expect(url.searchParams.get('status')).toBe('CONFIRMED')
    expect(url.searchParams.has('sort')).toBe(false)
    expect(result).toEqual({ items: [], meta: { page: 1, pageSize: 20, total: 0 } })
  })

  it('變更狀態：帶 expectedVersion，沒有原因時送 null', async () => {
    respond(200, { data: { id: 'a-1' } })
    await changeAppointmentStatus('a-1', { expectedVersion: 3, status: 'CONFIRMED' })
    expect(lastRequest().method).toBe('PATCH')
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/appointments/a-1/status')
    expect(await lastBody()).toEqual({ expectedVersion: 3, status: 'CONFIRMED', reason: null })

    await changeAppointmentStatus('a-1', { expectedVersion: 4, status: 'REJECTED', reason: '當日法會額滿' })
    expect(await lastBody()).toEqual({ expectedVersion: 4, status: 'REJECTED', reason: '當日法會額滿' })
  })

  it('改期：一律送出時段數（縮成一個時段也要明確指定）', async () => {
    respond(200, { data: { id: 'a-1' } })
    await rescheduleAppointment('a-1', { expectedVersion: 2, serviceId: 'svc-1', slotId: 'slot-9', slotCount: 1, reason: '家屬要求' })
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/appointments/a-1/reschedule')
    expect(await lastBody()).toEqual({ expectedVersion: 2, serviceId: 'svc-1', slotId: 'slot-9', slotCount: 1, reason: '家屬要求' })
  })

  it('內部備註：清空時送 null', async () => {
    respond(200, { data: { id: 'a-1' } })
    await updateAppointmentNotes('a-1', { expectedVersion: 5, internalNote: '' })
    expect(await lastBody()).toEqual({ expectedVersion: 5, internalNote: null })
  })

  it('版本衝突時丟出 ApiError（EDIT_CONFLICT），由畫面重新取得資料', async () => {
    respond(409, { error: { code: 'EDIT_CONFLICT', message: '已被更新', requestId: 'r-1' } })
    await expect(changeAppointmentStatus('a-1', { expectedVersion: 1, status: 'CANCELLED' })).rejects.toBeInstanceOf(ApiError)
    await expect(changeAppointmentStatus('a-1', { expectedVersion: 1, status: 'CANCELLED' })).rejects.toMatchObject({ code: 'EDIT_CONFLICT' })
  })

  it('時段列表：沒有指定服務時不送 serviceId', async () => {
    respond(200, { data: [] })
    await fetchSlots({ from: '2026-12-01', to: '2026-12-31' })
    let url = new URL(lastRequest().url)
    expect(url.searchParams.get('from')).toBe('2026-12-01')
    expect(url.searchParams.get('to')).toBe('2026-12-31')
    expect(url.searchParams.has('serviceId')).toBe(false)

    await fetchSlots({ from: '2026-12-01', to: '2026-12-31', serviceId: 'svc-2' })
    url = new URL(lastRequest().url)
    expect(url.searchParams.get('serviceId')).toBe('svc-2')
  })
})

describe('exportAppointmentsCsv（主管匯出）', () => {
  it('沿用列表的篩選與排序，但不帶分頁；無效值同樣忽略', async () => {
    fetchFileMock.mockResolvedValue({ blob: new Blob(['']), filename: 'appointments.csv' })
    await exportAppointmentsCsv({ status: 'PENDING', overdue: 'true', page: 3, pageSize: 50, sort: 'startsAt', order: 'sideways' })
    expect(fetchFileMock).toHaveBeenCalledWith(
      '/api/v1/admin/appointments/export.csv',
      { status: 'PENDING', overdue: 'true', sort: 'startsAt' },
      'appointments.csv',
    )
  })
})
