import type { APIRequestContext, APIResponse, BrowserContext } from '@playwright/test'
import { getE2EEnvironment } from './env.ts'

/*
 * 透過 API 登入與送出變更請求。
 * 一律經 web 代理（APP_ORIGIN/api/...）呼叫，Cookie 因此存在瀏覽器實際使用的網域；
 * 傳入 context.request 時，Set-Cookie 會直接寫進該 browser context，之後開頁面就是登入狀態。
 */

export const SESSION_COOKIE_NAME = 'ntg.sid'

export interface Credentials {
  email: string
  password: string
}

type MutationMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface MutationOptions {
  /** 預設 true；false 時不帶 X-CSRF-Token，用於驗證 CSRF 防護 */
  csrf?: boolean
  /** 預設 APP_ORIGIN；給 null 則不送 Origin，用於驗證 Origin 檢查 */
  origin?: string | null
  headers?: Record<string, string>
}

export function apiUrl(pathname: string): string {
  return new URL(pathname, getE2EEnvironment().appOrigin).href
}

/** GET /api/v1/auth/csrf → { data: { token } } */
export async function fetchCsrfToken(request: APIRequestContext): Promise<string> {
  const response = await request.get(apiUrl('/api/v1/auth/csrf'))
  if (!response.ok()) throw new Error(`取得 CSRF token 失敗：${response.status()} ${await response.text()}`)
  const body: unknown = await response.json()
  const token = readNested(body, ['data', 'token'])
  if (typeof token !== 'string' || token === '') throw new Error(`CSRF 回應格式不符：${JSON.stringify(body)}`)
  return token
}

/**
 * 送出變更請求（自動帶 CSRF token 與 Origin）。每次都重新取 token，登入後 Session 換新也不會失效。
 * 回傳原始回應，由測試自行斷言狀態碼。
 */
export async function sendMutation(
  request: APIRequestContext,
  method: MutationMethod,
  pathname: string,
  data?: unknown,
  options: MutationOptions = {},
): Promise<APIResponse> {
  const headers: Record<string, string> = { ...options.headers }
  if (options.csrf !== false) headers['X-CSRF-Token'] = await fetchCsrfToken(request)
  const origin = options.origin === undefined ? getE2EEnvironment().appOrigin : options.origin
  if (origin !== null) headers.Origin = origin
  return request.fetch(apiUrl(pathname), { method, headers, ...(data === undefined ? {} : { data }) })
}

/** 送出登入請求並回傳原始回應；給驗證失敗情境（錯密碼、停用、缺 CSRF）的測試使用 */
export function apiLogin(
  request: APIRequestContext,
  credentials: Credentials,
  options: MutationOptions = {},
): Promise<APIResponse> {
  return sendMutation(request, 'POST', '/api/v1/auth/login', credentials, options)
}

/** 以 API 登入，Session Cookie 寫入 browser context；失敗直接拋錯 */
export async function loginViaApi(context: BrowserContext, credentials: Credentials): Promise<void> {
  const response = await apiLogin(context.request, credentials)
  if (!response.ok()) {
    throw new Error(`API 登入失敗（${credentials.email}）：${response.status()} ${await response.text()}`)
  }
  const cookies = await context.cookies(getE2EEnvironment().appOrigin)
  if (!cookies.some((cookie) => cookie.name === SESSION_COOKIE_NAME)) {
    throw new Error(`登入成功但 context 沒有 ${SESSION_COOKIE_NAME} Cookie`)
  }
}

function readNested(value: unknown, keys: readonly string[]): unknown {
  let current = value
  for (const key of keys) {
    if (typeof current !== 'object' || current === null || !(key in current)) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}
