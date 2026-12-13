import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, NetworkError } from '../../../lib/api/errors'
import { fetchFile, filenameFromDisposition } from './downloadFile'

/*
 * 主管匯出 CSV：從 Content-Disposition 取檔名（含中文檔名的 filename*=UTF-8''…），
 * 請求失敗時與其他 API 一樣丟出 ApiError／NetworkError，成功才交給瀏覽器下載。
 */

describe('filenameFromDisposition', () => {
  it('優先使用 RFC 5987 編碼的檔名（中文檔名）', () => {
    const header = `attachment; filename="appointments.csv"; filename*=UTF-8''${encodeURIComponent('預約清單_2026-12.csv')}`
    expect(filenameFromDisposition(header, 'fallback.csv')).toBe('預約清單_2026-12.csv')
  })

  it('只有一般 filename 時使用它（有無引號都可以）', () => {
    expect(filenameFromDisposition('attachment; filename="appointments-20261212.csv"', 'fallback.csv')).toBe('appointments-20261212.csv')
    expect(filenameFromDisposition('attachment; filename=export.csv', 'fallback.csv')).toBe('export.csv')
  })

  it('編碼錯誤時改用一般 filename；都沒有時用預設檔名', () => {
    expect(filenameFromDisposition(`attachment; filename*=UTF-8''%E0%A4%A; filename="plain.csv"`, 'fallback.csv')).toBe('plain.csv')
    expect(filenameFromDisposition('attachment', 'fallback.csv')).toBe('fallback.csv')
    expect(filenameFromDisposition(null, 'fallback.csv')).toBe('fallback.csv')
  })
})

describe('fetchFile', () => {
  const fetchMock = vi.fn<(input: URL, init?: RequestInit) => Promise<Response>>()

  beforeEach(() => {
    vi.stubGlobal('window', { location: { origin: 'http://web.test' } })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('以同源 GET 下載（不需要 CSRF），空白查詢參數不送出', async () => {
    fetchMock.mockResolvedValue(
      new Response('reference,name\n', {
        status: 200,
        headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="appointments-1212.csv"' },
      }),
    )
    const file = await fetchFile('/api/v1/admin/appointments/export.csv', { status: 'PENDING', q: '', page: 2 }, 'appointments.csv')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url.origin).toBe('http://web.test')
    expect(url.pathname).toBe('/api/v1/admin/appointments/export.csv')
    expect([...url.searchParams.entries()]).toEqual([
      ['status', 'PENDING'],
      ['page', '2'],
    ])
    expect(init).toMatchObject({ method: 'GET', credentials: 'same-origin', headers: { Accept: 'text/csv' } })
    expect(file.filename).toBe('appointments-1212.csv')
    expect(await file.blob.text()).toBe('reference,name\n')
  })

  it('沒有 Content-Disposition 時用預設檔名', async () => {
    fetchMock.mockResolvedValue(new Response('a,b\n', { status: 200 }))
    expect((await fetchFile('/x.csv', {}, 'appointments.csv')).filename).toBe('appointments.csv')
  })

  it('超過匯出上限等錯誤回應轉成 ApiError（保留錯誤代碼與訊息）', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'EXPORT_TOO_LARGE', message: '超過 5000 筆，請縮小範圍', requestId: 'r-1' } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const error: unknown = await fetchFile('/x.csv', {}, 'a.csv').catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 400, code: 'EXPORT_TOO_LARGE', message: '超過 5000 筆，請縮小範圍', requestId: 'r-1' })
  })

  it('沒有權限（403）時丟出 ApiError，不會觸發下載', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: '限主管' } }), { status: 403, headers: { 'Content-Type': 'application/json' } }))
    await expect(fetchFile('/x.csv', {}, 'a.csv')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
  })

  it('連不到伺服器時丟出 NetworkError', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    await expect(fetchFile('/x.csv', {}, 'a.csv')).rejects.toBeInstanceOf(NetworkError)
  })
})
