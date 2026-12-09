import { InvalidResponseError, toApiError, toTransportError } from './errors'

/*
 * openapi-fetch 回傳 { data } 或 { error }；這裡統一轉成「成功回資料、失敗丟 ApiError」，
 * 讓 TanStack Query 與 loader 用一般的 try/catch 與錯誤邊界處理。
 *   const me = await unwrap(apiClient.GET('/api/v1/auth/me', { signal }))
 *   await unwrapEmpty(apiClient.POST('/api/v1/auth/logout'))   // 204 等沒有內容的回應
 */

/** openapi-fetch 各端點回傳型別的共同形狀 */
type ClientResult = { data?: unknown; error?: unknown; response: Response }

async function settle<R extends ClientResult>(call: Promise<R>): Promise<R> {
  let result: R
  try {
    result = await call
  } catch (error) {
    throw toTransportError(error)
  }
  // openapi-fetch 以 response.ok 區分成功與失敗，這裡用同一個條件
  if (!result.response.ok) throw toApiError(result.response, result.error)
  return result
}

/** 成功且有內容的回應；成功卻沒有內容視為契約錯誤 */
export async function unwrap<R extends ClientResult>(call: Promise<R>): Promise<NonNullable<R['data']>> {
  const { data } = await settle(call)
  if (data === undefined || data === null) throw new InvalidResponseError('成功回應缺少內容')
  return data
}

/** 成功但不需要內容的回應（例如 204） */
export async function unwrapEmpty(call: Promise<ClientResult>): Promise<void> {
  await settle(call)
}
