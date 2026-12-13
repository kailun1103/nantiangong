import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest, resetCsrfToken } from './client'
import { CSRF_HEADER } from './csrf'
import { ApiError } from './errors'

/*
 * 瀏覽器端 API client：
 * - 伺服器端（SSR loader）誤用時明確報錯，不會帶著錯誤的身分或位址送出請求；
 * - 變更類請求自動帶 CSRF token；登入、登出後 resetCsrfToken() 讓下一次重新取得。
 * 以假的 window 與 fetch 模擬瀏覽器。
 */

const fetchMock = vi.fn<(request: Request) => Promise<Response>>()
const ORIGIN = 'http://web.test'

/** 瀏覽器的 Request 會以目前頁面解析相對網址（例如 CSRF 的 /api/v1/auth/csrf）；Node 沒有頁面網址，這裡補上 */
class BrowserRequest extends Request {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(typeof input === 'string' && input.startsWith('/') ? new URL(input, ORIGIN) : input, init)
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function sentRequests(): Request[] {
  return fetchMock.mock.calls.map(([request]) => request)
}

describe('伺服器端誤用', () => {
  it('沒有 window（SSR）時拒絕送出，提示改用 client.server', async () => {
    await expect(apiRequest('GET', '/api/v1/auth/me')).rejects.toThrow('client.server')
  })
})

describe('apiRequest（瀏覽器端）', () => {
  let tokenCount = 0

  beforeEach(() => {
    tokenCount = 0
    vi.stubGlobal('window', { location: { origin: ORIGIN } })
    vi.stubGlobal('Request', BrowserRequest)
    vi.stubGlobal('fetch', fetchMock)
    resetCsrfToken()
    fetchMock.mockImplementation((request) => {
      if (new URL(request.url).pathname === '/api/v1/auth/csrf') {
        tokenCount += 1
        return Promise.resolve(json(200, { data: { token: `csrf-${tokenCount}` } }))
      }
      if (request.method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }))
      return Promise.resolve(json(200, { data: { ok: true } }))
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('GET：同源網址，略過空白的查詢參數，不取 CSRF token', async () => {
    const result = await apiRequest('GET', '/api/v1/admin/items', { query: { q: '法會', page: 2, empty: '', none: null, missing: undefined, flag: false } })
    expect(result).toEqual({ data: { ok: true } })
    const [request] = sentRequests()
    expect(sentRequests()).toHaveLength(1)
    const url = new URL(request.url)
    expect(url.origin).toBe(ORIGIN)
    expect([...url.searchParams.entries()]).toEqual([
      ['q', '法會'],
      ['page', '2'],
      ['flag', 'false'],
    ])
    expect(request.headers.get('accept')).toBe('application/json')
    expect(request.headers.has(CSRF_HEADER)).toBe(false)
    expect(request.credentials).toBe('same-origin')
  })

  it('POST：先取得 CSRF token 再送出，內容以 JSON 傳送；之後的變更請求沿用同一個 token', async () => {
    await apiRequest('POST', '/api/v1/admin/items', { body: { name: '春季法會' } })
    await apiRequest('PATCH', '/api/v1/admin/items/1', { body: { name: '秋季法會' } })

    const requests = sentRequests()
    expect(requests.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
      'GET /api/v1/auth/csrf',
      'POST /api/v1/admin/items',
      'PATCH /api/v1/admin/items/1',
    ])
    expect(requests[1].headers.get(CSRF_HEADER)).toBe('csrf-1')
    expect(requests[1].headers.get('content-type')).toBe('application/json')
    expect(await requests[1].text()).toBe(JSON.stringify({ name: '春季法會' }))
    expect(requests[2].headers.get(CSRF_HEADER)).toBe('csrf-1')
  })

  it('上傳（FormData）原樣送出，不轉成 JSON', async () => {
    const form = new FormData()
    form.set('title', '正殿')
    await apiRequest('POST', '/api/v1/admin/media', { body: form })
    const upload = sentRequests()[1]
    expect(upload.headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/)
    expect(await upload.text()).toContain('正殿')
  })

  it('204 沒有內容時回傳 undefined', async () => {
    await expect(apiRequest('DELETE', '/api/v1/admin/items/1')).resolves.toBeUndefined()
  })

  it('登入、登出後重設 token：下一次變更請求重新取得', async () => {
    await apiRequest('POST', '/api/v1/admin/items', { body: {} })
    resetCsrfToken()
    await apiRequest('POST', '/api/v1/admin/items', { body: {} })
    const posts = sentRequests().filter((r) => r.method === 'POST')
    expect(posts.map((r) => r.headers.get(CSRF_HEADER))).toEqual(['csrf-1', 'csrf-2'])
  })

  it('失敗回應轉成 ApiError（保留代碼與欄位錯誤）', async () => {
    fetchMock.mockImplementation((request) => {
      if (new URL(request.url).pathname === '/api/v1/auth/csrf') return Promise.resolve(json(200, { data: { token: 't' } }))
      return Promise.resolve(json(422, { error: { code: 'VALIDATION_ERROR', message: '資料有誤', fieldErrors: { name: ['請填寫名稱'] } } }))
    })
    const error: unknown = await apiRequest('POST', '/api/v1/admin/items', { body: {} }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 422, code: 'VALIDATION_ERROR', fieldErrors: { name: '請填寫名稱' } })
  })
})
