// @vitest-environment happy-dom
import type { paths } from '@nantiangong/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onSessionEnded, type SessionEndReason } from '../../lib/api/session'
import { useChangePassword } from './accounts/useOwnAccount'
import { useLogout, useLogoutAll } from './useLogout'

/*
 * 登出與結束登入的收尾：重設 CSRF token → 通知登入閘門（logout）→ 清除全部快取 → 回登入頁。
 * - session 早已失效（401）也視為已登出；
 * - 其他失敗（例如 500）留在原頁，不假裝已登出，也不清掉快取；
 * - 變更密碼成功後伺服器已撤銷所有登入，同樣回登入頁並提示以新密碼登入。
 */

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())
const resetCsrfToken = vi.hoisted(() => vi.fn())

vi.mock('../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return {
    apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }),
    resetCsrfToken,
  }
})

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let reasons: SessionEndReason[] = []
let unsubscribe: () => void = () => undefined

beforeEach(() => {
  reasons = []
  unsubscribe = onSessionEnded((reason) => reasons.push(reason))
})

afterEach(() => {
  unsubscribe()
  cleanup()
  fetchMock.mockReset()
  resetCsrfToken.mockReset()
})

function renderWithProviders<T>(useHook: () => T) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queryClient.setQueryData(['booking', 'appointments', 'detail', 'a-1'], { participantName: '王小明' })
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, createElement(MemoryRouter, { initialEntries: ['/admin/booking'] }, children))
  const hook = renderHook(() => ({ value: useHook(), location: useLocation() }), { wrapper })
  return { hook, queryClient }
}

function lastPath(): string {
  const request = fetchMock.mock.calls.at(-1)?.[0]
  return request ? `${request.method} ${new URL(request.url).pathname}` : ''
}

describe('useLogout', () => {
  it('登出成功：重設 CSRF、通知閘門、清除快取並回登入頁', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    const { hook, queryClient } = renderWithProviders(useLogout)

    await act(async () => {
      await hook.result.current.value.mutateAsync()
    })

    expect(lastPath()).toBe('POST /api/v1/auth/logout')
    expect(resetCsrfToken).toHaveBeenCalledTimes(1)
    expect(reasons).toEqual(['logout'])
    expect(queryClient.getQueryData(['booking', 'appointments', 'detail', 'a-1'])).toBeUndefined()
    await waitFor(() => expect(hook.result.current.location.pathname).toBe('/admin/login'))
    expect(hook.result.current.location.search).toBe('')
  })

  it('登入早已失效（401）也視為已登出', async () => {
    fetchMock.mockResolvedValue(json(401, { error: { code: 'UNAUTHENTICATED', message: '請先登入' } }))
    const { hook } = renderWithProviders(useLogout)

    await act(async () => {
      await hook.result.current.value.mutateAsync()
    })

    expect(reasons).toEqual(['logout'])
    await waitFor(() => expect(hook.result.current.location.pathname).toBe('/admin/login'))
  })

  it('其他失敗留在原頁，不假裝已登出，也不清除快取', async () => {
    fetchMock.mockResolvedValue(json(500, { error: { code: 'INTERNAL_ERROR', message: '系統暫時無法處理' } }))
    const { hook, queryClient } = renderWithProviders(useLogout)

    await act(async () => {
      await hook.result.current.value.mutateAsync().catch(() => undefined)
    })

    await waitFor(() => expect(hook.result.current.value.isError).toBe(true))
    expect(hook.result.current.value.error).toMatchObject({ status: 500 })
    expect(resetCsrfToken).not.toHaveBeenCalled()
    expect(reasons).toEqual([])
    expect(queryClient.getQueryData(['booking', 'appointments', 'detail', 'a-1'])).toEqual({ participantName: '王小明' })
    expect(hook.result.current.location.pathname).toBe('/admin/booking')
  })
})

describe('useLogoutAll／useChangePassword', () => {
  it('登出所有裝置成功後，本裝置也回登入頁', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    const { hook } = renderWithProviders(useLogoutAll)

    await act(async () => {
      await hook.result.current.value.mutateAsync()
    })

    expect(lastPath()).toBe('POST /api/v1/auth/logout-all')
    expect(reasons).toEqual(['logout'])
    await waitFor(() => expect(hook.result.current.location.pathname).toBe('/admin/login'))
  })

  it('變更密碼成功：回登入頁並帶「密碼已變更」提示', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }))
    const { hook, queryClient } = renderWithProviders(useChangePassword)

    await act(async () => {
      await hook.result.current.value.mutateAsync({ currentPassword: 'old password 1', newPassword: 'new password 12' })
    })

    expect(lastPath()).toBe('POST /api/v1/auth/change-password')
    expect(resetCsrfToken).toHaveBeenCalledTimes(1)
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    await waitFor(() => expect(`${hook.result.current.location.pathname}${hook.result.current.location.search}`).toBe('/admin/login?reason=password-changed'))
  })

  it('目前密碼錯誤時留在原頁', async () => {
    fetchMock.mockResolvedValue(json(400, { error: { code: 'INVALID_CREDENTIALS', message: '目前密碼不正確' } }))
    const { hook } = renderWithProviders(useChangePassword)

    await act(async () => {
      await hook.result.current.value.mutateAsync({ currentPassword: 'wrong', newPassword: 'new password 12' }).catch(() => undefined)
    })

    expect(reasons).toEqual([])
    expect(hook.result.current.location.pathname).toBe('/admin/booking')
  })
})
