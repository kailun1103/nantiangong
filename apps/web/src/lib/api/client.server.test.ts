import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServerApiClient, readRequestCookie } from './client.server'
import { NetworkError } from './errors'

/*
 * SSR 專用的 API client：直接呼叫 INTERNAL_API_ORIGIN。
 * 只有明確傳入 cookie（需要登入的預覽頁）才轉送使用者身分；公開頁不帶 Cookie，避免把登入身分混進公開頁面。
 */

const fetchMock = vi.fn<(request: Request) => Promise<Response>>()

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_ORIGIN', 'http://api.internal:3000')
  vi.stubGlobal('fetch', fetchMock)
  // 每次請求都給新的 Response（同一個 Response 的內容只能讀一次）
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

function sent(): Request {
  const request = fetchMock.mock.calls.at(-1)?.[0]
  if (!request) throw new Error('沒有送出請求')
  return request
}

describe('createServerApiClient', () => {
  it('預設不帶 Cookie，只要求 JSON', async () => {
    await createServerApiClient().GET('/api/v1/public/services')
    expect(sent().url).toBe('http://api.internal:3000/api/v1/public/services')
    expect(sent().headers.get('cookie')).toBeNull()
    expect(sent().headers.get('accept')).toBe('application/json')
  })

  it('明確傳入 cookie 與 requestId 時才轉送（預覽頁需要登入身分）', async () => {
    await createServerApiClient({ cookie: 'nt_session=abc', requestId: 'req-9' }).GET('/api/v1/auth/me')
    expect(sent().headers.get('cookie')).toBe('nt_session=abc')
    expect(sent().headers.get('x-request-id')).toBe('req-9')
  })

  it('cookie 為 null 或空字串時不送 Cookie 標頭', async () => {
    await createServerApiClient({ cookie: null }).GET('/api/v1/public/services')
    expect(sent().headers.get('cookie')).toBeNull()
    await createServerApiClient({ cookie: '' }).GET('/api/v1/public/services')
    expect(sent().headers.get('cookie')).toBeNull()
  })

  it('連不到 API 時丟出 NetworkError', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    await expect(createServerApiClient().GET('/api/v1/public/services')).rejects.toBeInstanceOf(NetworkError)
  })

  it('INTERNAL_API_ORIGIN 未設定時建立 client 就失敗，不會默默打到錯的位址', () => {
    vi.stubEnv('INTERNAL_API_ORIGIN', '')
    expect(() => createServerApiClient()).toThrow('INTERNAL_API_ORIGIN')
  })
})

describe('readRequestCookie', () => {
  it('取出瀏覽器送來的 Cookie；沒有時為 null', () => {
    expect(readRequestCookie(new Request('http://web.test/admin/preview', { headers: { cookie: 'a=1; b=2' } }))).toBe('a=1; b=2')
    expect(readRequestCookie(new Request('http://web.test/'))).toBeNull()
  })
})
