import type { paths } from '@nantiangong/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isUnauthenticated } from '../../../lib/api/errors'
import { fetchCurrentAdmin } from '../useMe'
import { acceptInvite, fetchAdminUsers, login, requestPasswordReset, resetPassword, revokeSessions, updateAdminUser } from './api'

/*
 * 帳號與登入相關 API：
 * - 目前帳號查詢在未登入時以 401 失敗（登入閘門據此導向登入頁）；
 * - 忘記密碼只回傳伺服器的中性訊息（不透露帳號是否存在）；
 * - 重設密碼、接受邀請以信件中的一次性 token 送出新密碼。
 * 瀏覽器 API client 以同一套 openapi-fetch 建立、接到假的 fetch，驗證實際送出的請求。
 */

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())

vi.mock('../../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return { apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }) }
})

afterEach(() => {
  fetchMock.mockReset()
})

function respond(status: number, body?: unknown) {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      body === undefined
        ? new Response(null, { status })
        : new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
    ),
  )
}

function lastRequest(): Request {
  const request = fetchMock.mock.calls.at(-1)?.[0]
  if (!request) throw new Error('沒有送出請求')
  return request
}

const me = { id: 'u-1', email: 'admin@example.com', displayName: '管理員', role: 'SUPERVISOR' }

describe('目前帳號', () => {
  it('已登入時回傳帳號資料', async () => {
    respond(200, { data: me })
    await expect(fetchCurrentAdmin()).resolves.toEqual(me)
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/auth/me')
  })

  it('未登入時以 401 失敗，可被辨識為「未登入」', async () => {
    respond(401, { error: { code: 'UNAUTHENTICATED', message: '請先登入' } })
    const error: unknown = await fetchCurrentAdmin().catch((caught: unknown) => caught)
    expect(isUnauthenticated(error)).toBe(true)
  })
})

describe('帳號管理（主管）', () => {
  it('帳號列表：查詢參數照送，分頁資訊攤平', async () => {
    respond(200, { data: [{ id: 'u-2' }], meta: { page: 2, pageSize: 20, total: 21 } })
    const result = await fetchAdminUsers({ page: 2, q: 'wang' })
    const url = new URL(lastRequest().url)
    expect(url.pathname).toBe('/api/v1/admin/users')
    expect(url.searchParams.get('page')).toBe('2')
    expect(url.searchParams.get('q')).toBe('wang')
    expect(result).toEqual({ items: [{ id: 'u-2' }], total: 21, page: 2, pageSize: 20 })
  })

  it('修改帳號以 PATCH 送到該帳號；撤銷登入接受 204', async () => {
    respond(200, { data: { id: 'u-2', role: 'ADMIN' } })
    await updateAdminUser('u-2', { role: 'ADMIN' })
    expect(lastRequest().method).toBe('PATCH')
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/users/u-2')
    expect(JSON.parse(await lastRequest().text())).toEqual({ role: 'ADMIN' })

    respond(204)
    await expect(revokeSessions('u-2')).resolves.toBeUndefined()
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/users/u-2/revoke-sessions')
  })

  it('非主管操作時 API 回 403，錯誤原樣交給畫面顯示', async () => {
    respond(403, { error: { code: 'FORBIDDEN', message: '此操作限管理員使用' } })
    await expect(updateAdminUser('u-2', { role: 'SUPERVISOR' })).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN', message: '此操作限管理員使用' })
  })
})

describe('登入與密碼', () => {
  it('登入送出帳號密碼；帳密錯誤時丟出錯誤', async () => {
    respond(200, { data: { user: me } })
    await login({ email: 'admin@example.com', password: 'correct horse' })
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/auth/login')
    expect(JSON.parse(await lastRequest().text())).toEqual({ email: 'admin@example.com', password: 'correct horse' })

    respond(401, { error: { code: 'INVALID_CREDENTIALS', message: '帳號或密碼錯誤' } })
    await expect(login({ email: 'admin@example.com', password: 'wrong' })).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' })
  })

  it('忘記密碼只回傳伺服器的中性訊息', async () => {
    respond(200, { data: { message: '若帳號存在，將寄出重設密碼信件。' } })
    await expect(requestPasswordReset('someone@example.com')).resolves.toBe('若帳號存在，將寄出重設密碼信件。')
    expect(JSON.parse(await lastRequest().text())).toEqual({ email: 'someone@example.com' })
  })

  it('重設密碼與接受邀請以一次性 token 送出新密碼', async () => {
    respond(204)
    await resetPassword('token-1', 'new password 123')
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/auth/reset-password')
    expect(JSON.parse(await lastRequest().text())).toEqual({ token: 'token-1', newPassword: 'new password 123' })

    await acceptInvite('token-2', 'invite password 123')
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/auth/accept-invite')
    expect(JSON.parse(await lastRequest().text())).toEqual({ token: 'token-2', newPassword: 'invite password 123' })
  })

  it('token 過期或已使用時丟出錯誤，不假裝成功', async () => {
    respond(400, { error: { code: 'TOKEN_INVALID', message: '連結已失效' } })
    await expect(resetPassword('expired', 'new password 123')).rejects.toMatchObject({ code: 'TOKEN_INVALID', message: '連結已失效' })
  })
})
