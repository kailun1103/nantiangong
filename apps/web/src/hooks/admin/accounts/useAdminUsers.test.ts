// @vitest-environment happy-dom
import type { paths } from '@nantiangong/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { authKeys } from '../../../lib/query/keys'
import { accountsKeys } from './keys'
import { useInviteAdminUser, useUpdateAdminUser } from './useAdminUsers'
import { useUpdateProfile } from './useOwnAccount'

/*
 * 帳號管理的快取更新：
 * - 邀請成功，或「帳號已建立但邀請信寄送失敗」（502 MAIL_DELIVERY_FAILED）都要更新列表，
 *   讓「寄送失敗」與重寄按鈕出現；其他失敗（例如 Email 重複）不動列表；
 * - 修改帳號後列表與目前帳號（可能改的是自己的名稱或角色）一起更新；
 * - 本人改顯示名稱後，外框的名稱直接換成新的。
 */

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())

vi.mock('../../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return { apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }) }
})

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  cleanup()
  fetchMock.mockReset()
})

const LIST = accountsKeys.userList({ page: 1 })

function setup<T>(useHook: () => T) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queryClient.setQueryData(LIST, { items: [], total: 0, page: 1, pageSize: 20 })
  queryClient.setQueryData(authKeys.me, { id: 'u-1', displayName: '舊名稱', role: 'SUPERVISOR' })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children)
  const hook = renderHook(useHook, { wrapper })
  const invalidated = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated
  return { hook, queryClient, invalidated }
}

const invite = { email: 'new@example.com', displayName: '新同仁', role: 'ADMIN' } as const

describe('useInviteAdminUser', () => {
  it('邀請成功後更新帳號列表', async () => {
    fetchMock.mockResolvedValue(json(201, { data: { id: 'u-9' } }))
    const { hook, invalidated } = setup(useInviteAdminUser)
    await act(async () => {
      await hook.result.current.mutateAsync(invite)
    })
    expect(invalidated(LIST)).toBe(true)
  })

  it('帳號已建立但邀請信寄送失敗（MAIL_DELIVERY_FAILED）也更新列表，讓重寄按鈕出現', async () => {
    fetchMock.mockResolvedValue(json(502, { error: { code: 'MAIL_DELIVERY_FAILED', message: '邀請信寄送失敗' } }))
    const { hook, invalidated } = setup(useInviteAdminUser)
    await act(async () => {
      await hook.result.current.mutateAsync(invite).catch(() => undefined)
    })
    // mutation 的錯誤狀態在下一次 render 才反映到 result（CI 較慢時 act 結束後可能尚未更新）
    await waitFor(() => expect(hook.result.current.error).toMatchObject({ code: 'MAIL_DELIVERY_FAILED' }))
    expect(invalidated(LIST)).toBe(true)
  })

  it('其他失敗（例如 Email 已被使用）不更新列表', async () => {
    fetchMock.mockResolvedValue(json(409, { error: { code: 'EMAIL_TAKEN', message: 'Email 已被使用' } }))
    const { hook, invalidated } = setup(useInviteAdminUser)
    await act(async () => {
      await hook.result.current.mutateAsync(invite).catch(() => undefined)
    })
    expect(invalidated(LIST)).toBe(false)
  })
})

describe('修改帳號', () => {
  it('主管修改帳號後，列表與目前帳號一起更新（改的可能是自己）', async () => {
    fetchMock.mockResolvedValue(json(200, { data: { id: 'u-1', role: 'ADMIN' } }))
    const { hook, invalidated } = setup(useUpdateAdminUser)
    await act(async () => {
      await hook.result.current.mutateAsync({ id: 'u-1', payload: { role: 'ADMIN' } })
    })
    expect(invalidated(LIST)).toBe(true)
    expect(invalidated(authKeys.me)).toBe(true)
  })

  it('本人修改顯示名稱後，目前帳號直接換成伺服器回傳的資料', async () => {
    const updated = { id: 'u-1', displayName: '新名稱', role: 'SUPERVISOR' }
    fetchMock.mockResolvedValue(json(200, { data: updated }))
    const { hook, queryClient } = setup(useUpdateProfile)
    await act(async () => {
      await hook.result.current.mutateAsync({ displayName: '新名稱' })
    })
    expect(queryClient.getQueryData(authKeys.me)).toEqual(updated)
  })
})
