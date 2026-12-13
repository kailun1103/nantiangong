import createClient from 'openapi-fetch'
import type { paths } from '@nantiangong/contracts'
import { getInternalApiOrigin } from '../env.server'
import { previewRequest } from '../preview-request.server'
import { toTransportError } from './errors'

/*
 * SSR（loader）專用的 API client，直接呼叫 INTERNAL_API_ORIGIN。
 * - 每次呼叫建立新的 client，不在伺服器保存任何使用者狀態；
 * - 只有明確傳入 cookie（例如需要登入的預覽頁）才轉送，公開頁不帶使用者身分。
 */

export interface ServerApiOptions {
  /** 本次請求的 Cookie 標頭；用 readRequestCookie(request) 取得 */
  cookie?: string | null
  /** 讓 API 記錄與前端相同的 requestId（若有） */
  requestId?: string | null
}

async function serverFetch(request: Request): Promise<Response> {
  try {
    const preview = previewRequest.getStore()
    return await (preview ? preview.fetch(request) : fetch(request))
  } catch (error) {
    throw toTransportError(error)
  }
}

export function createServerApiClient(options: ServerApiOptions = {}) {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.cookie) headers.cookie = options.cookie
  if (options.requestId) headers['x-request-id'] = options.requestId
  return createClient<paths>({ baseUrl: getInternalApiOrigin(), headers, fetch: serverFetch })
}

/** 取出瀏覽器送來的 Cookie，只在需要登入身分的 loader 使用 */
export function readRequestCookie(request: Request): string | null {
  return request.headers.get('cookie')
}
