import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ApiError, NetworkError } from '../api/errors'
import { onSessionEnded, type SessionEndReason } from '../api/session'
import { createQueryClient } from './client'
import { authKeys } from './keys'

/*
 * TanStack Query 的共用設定（後台登入狀態的安全網）：
 * - 4xx 不重試，5xx 與網路錯誤最多重試兩次；
 * - 任何私人請求收到 401：通知登入閘門「登入已過期」並清除全部快取，避免下一位使用者看到上一位的資料；
 * - 唯一例外：「目前帳號」第一次查詢就 401，代表本來就沒登入，交給登入閘門導向登入頁。
 */

const unauthenticated = () => new ApiError({ status: 401, code: 'UNAUTHENTICATED', message: '登入已過期' })
const forbidden = () => new ApiError({ status: 403, code: 'FORBIDDEN', message: '沒有權限' })

let reasons: SessionEndReason[] = []
let unsubscribe: () => void = () => undefined

beforeEach(() => {
  reasons = []
  unsubscribe = onSessionEnded((reason) => reasons.push(reason))
})

afterEach(() => {
  unsubscribe()
})

/** 等待 queueMicrotask 排定的清除快取 */
const flushMicrotasks = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('重試規則', () => {
  function retryRule() {
    const retry = createQueryClient().getDefaultOptions().queries?.retry
    if (typeof retry !== 'function') throw new Error('queries.retry 應為函式')
    return retry
  }

  it('4xx（權限、驗證、找不到）重試也不會成功，不重試', () => {
    const retry = retryRule()
    for (const status of [400, 401, 403, 404, 409, 422, 429]) {
      expect(retry(0, new ApiError({ status, code: `HTTP_${status}`, message: '' }))).toBe(false)
    }
  })

  it('5xx 與網路錯誤最多重試兩次', () => {
    const retry = retryRule()
    const serverError = new ApiError({ status: 503, code: 'HTTP_503', message: '' })
    expect(retry(0, serverError)).toBe(true)
    expect(retry(1, serverError)).toBe(true)
    expect(retry(2, serverError)).toBe(false)
    const network = new NetworkError(new TypeError('fetch failed'))
    expect(retry(1, network)).toBe(true)
    expect(retry(2, network)).toBe(false)
  })

  it('變更類請求（mutation）一律不自動重試，避免重複送出', () => {
    expect(createQueryClient().getDefaultOptions().mutations?.retry).toBe(false)
  })
})

describe('收到 401 時結束登入', () => {
  it('私人資料查詢收到 401：通知「登入已過期」並清除全部快取', async () => {
    const client = createQueryClient()
    client.setQueryData(['booking', 'appointments', 'detail', 'a-1'], { participantName: '王小明' })

    await expect(client.fetchQuery({ queryKey: ['booking', 'dashboard'], queryFn: () => Promise.reject(unauthenticated()) })).rejects.toBeInstanceOf(
      ApiError,
    )
    expect(reasons).toEqual(['expired'])

    await flushMicrotasks()
    expect(client.getQueryData(['booking', 'appointments', 'detail', 'a-1'])).toBeUndefined()
    expect(client.getQueryCache().getAll()).toHaveLength(0)
  })

  it('「目前帳號」第一次查詢就 401（本來就沒登入）：不當成過期，也不清快取', async () => {
    const client = createQueryClient()
    client.setQueryData(['public', 'booking', 'services'], [])

    await expect(client.fetchQuery({ queryKey: authKeys.me, queryFn: () => Promise.reject(unauthenticated()) })).rejects.toBeInstanceOf(ApiError)
    await flushMicrotasks()

    expect(reasons).toEqual([])
    expect(client.getQueryData(['public', 'booking', 'services'])).toEqual([])
  })

  it('已登入後「目前帳號」重新查詢收到 401（被撤銷登入）：視為過期並清除快取', async () => {
    const client = createQueryClient()
    client.setQueryData(authKeys.me, { id: 'u-1', displayName: '管理員', role: 'ADMIN' })

    await expect(client.fetchQuery({ queryKey: authKeys.me, queryFn: () => Promise.reject(unauthenticated()), staleTime: 0 })).rejects.toBeInstanceOf(
      ApiError,
    )
    expect(reasons).toEqual(['expired'])
    await flushMicrotasks()
    expect(client.getQueryData(authKeys.me)).toBeUndefined()
  })

  it('變更類請求收到 401 同樣結束登入', async () => {
    const client = createQueryClient()
    client.setQueryData(['accounts', 'users'], [{ id: 'u-2' }])
    const mutation = client.getMutationCache().build(client, { mutationFn: () => Promise.reject(unauthenticated()) })

    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(ApiError)
    expect(reasons).toEqual(['expired'])
    await flushMicrotasks()
    expect(client.getQueryData(['accounts', 'users'])).toBeUndefined()
  })

  it('403（沒有權限）、其他錯誤不會結束登入，也不清快取', async () => {
    const client = createQueryClient()
    client.setQueryData(['content', 'EVENT', 'list'], [])

    await expect(client.fetchQuery({ queryKey: ['accounts', 'users', 'list', {}], queryFn: () => Promise.reject(forbidden()) })).rejects.toBeInstanceOf(
      ApiError,
    )
    const mutation = client.getMutationCache().build(client, { mutationFn: () => Promise.reject(forbidden()) })
    await expect(mutation.execute(undefined)).rejects.toBeInstanceOf(ApiError)
    await flushMicrotasks()

    expect(reasons).toEqual([])
    expect(client.getQueryData(['content', 'EVENT', 'list'])).toEqual([])
  })
})
