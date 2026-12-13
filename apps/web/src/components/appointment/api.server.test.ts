import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadBookableServices } from './api.server'

/*
 * 預約頁 SSR 先取得可預約服務：成功時直接輸出服務清單；
 * API 暫停、回錯誤或網路失敗時回 null（不讓整頁變成錯誤頁，改由瀏覽器端重試）。
 */

const fetchMock = vi.fn<(request: Request) => Promise<Response>>()

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_ORIGIN', 'http://api.internal:3000')
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const summary = {
  id: 'content-1',
  slug: 'buyun-jigai',
  name: '補運祭改',
  mark: '運',
  tagline: '',
  image: null,
  sortOrder: 1,
  booking: { serviceId: 'svc-1', enabled: true, specialDateOnly: false, allowMultiSlot: true },
}

describe('loadBookableServices（預約頁 SSR）', () => {
  it('向內部 API 位址取得服務清單，只留開放預約的服務，且不帶使用者 Cookie', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { data: [summary, { ...summary, slug: 'off', booking: { ...summary.booking, serviceId: 'svc-2', enabled: false } }] }),
    )
    const services = await loadBookableServices()

    const request = fetchMock.mock.calls[0][0]
    expect(request.url).toBe('http://api.internal:3000/api/v1/public/services')
    expect(request.headers.get('cookie')).toBeNull()
    expect(services).toEqual([
      { serviceId: 'svc-1', slug: 'buyun-jigai', name: '補運祭改', mark: '運', tagline: '', specialDateOnly: false, allowMultiSlot: true },
    ])
  })

  it('API 回錯誤（例如維護中 503）時回 null', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503, { error: { code: 'MAINTENANCE', message: '維護中' } }))
    await expect(loadBookableServices()).resolves.toBeNull()
  })

  it('連不到 API 時回 null', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    await expect(loadBookableServices()).resolves.toBeNull()
  })

  it('成功卻沒有內容（契約錯誤）時也回 null，交給瀏覽器重試', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    await expect(loadBookableServices()).resolves.toBeNull()
  })
})
