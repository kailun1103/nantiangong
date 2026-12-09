import createClient from 'openapi-fetch'
import type { paths } from '@nantiangong/contracts'
import { CSRF_PATH, createCsrfFetch } from './csrf'
import { readResponseBody, toApiError } from './errors'

/*
 * 瀏覽器端 API client：同源呼叫 /api/v1/*（由 web 伺服器代理到 Nest），Cookie 由瀏覽器自動帶上。
 * 模組載入時不碰 window，SSR 匯入本檔不會出錯；實際送出請求時才檢查是否在瀏覽器。
 */

const csrfFetch = createCsrfFetch({ fetch: (request) => fetch(request), csrfUrl: CSRF_PATH })

function assertBrowser(): void {
  if (typeof window === 'undefined') {
    throw new Error('瀏覽器 API client 不可在伺服器端使用；loader 請改用 lib/api/client.server.ts')
  }
}

function browserFetch(request: Request): Promise<Response> {
  assertBrowser()
  return csrfFetch(request)
}

/** 登入、登出後 session 改變，下一次變更請求要重新取得 CSRF token */
export function resetCsrfToken(): void {
  csrfFetch.reset()
}

/**
 * 型別化 client：路徑、參數與回應型別來自 @nantiangong/contracts（含 /api/v1 前綴）。
 * 搭配 unwrap() 使用：const me = await unwrap(apiClient.GET('/api/v1/auth/me', { signal }))
 */
export const apiClient = createClient<paths>({ baseUrl: '', fetch: browserFetch, credentials: 'same-origin' })

type QueryValue = string | number | boolean | null | undefined

export interface ApiRequestOptions {
  query?: Record<string, QueryValue>
  /** 一般物件以 JSON 送出；FormData（上傳）原樣送出 */
  body?: unknown
  signal?: AbortSignal
}

export type ApiMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/**
 * 不經 OpenAPI 型別的請求，回傳未驗證的 JSON（unknown），呼叫端必須自行驗證格式。
 * 用於 contracts 尚未涵蓋的端點；契約產生後應改用 apiClient。
 */
export async function apiRequest(method: ApiMethod, path: string, options: ApiRequestOptions = {}): Promise<unknown> {
  assertBrowser()
  const url = new URL(path, window.location.origin)
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
  }
  const headers = new Headers({ Accept: 'application/json' })
  let body: BodyInit | undefined
  if (options.body instanceof FormData) {
    body = options.body
  } else if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }
  const response = await browserFetch(
    new Request(url, { method, headers, body, signal: options.signal, credentials: 'same-origin' }),
  )
  const payload = await readResponseBody(response)
  if (!response.ok) throw toApiError(response, payload)
  return payload
}
