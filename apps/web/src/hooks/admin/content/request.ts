import { InvalidResponseError, toTransportError } from '../../../lib/api/errors'
import { toContentApiError } from './errors'

/*
 * 內容 API 呼叫：搭配 apiClient（型別來自 @nantiangong/contracts）使用。
 * 與共用 unwrap() 相同，差別在失敗時丟出 ContentApiError，保留 EDIT_CONFLICT 的 current、
 * CONTENT_IN_USE 的 references、PUBLISH_BLOCKED 的 issues 等附加欄位。
 *   const body = await contentCall(apiClient.GET('/api/v1/admin/content/{kind}/{id}', { params, signal }))
 */

type ClientResult = { data?: unknown; error?: unknown; response: Response }

export async function contentCall<R extends ClientResult>(call: Promise<R>): Promise<NonNullable<R['data']>> {
  let result: R
  try {
    result = await call
  } catch (error) {
    throw toTransportError(error)
  }
  if (!result.response.ok) throw toContentApiError(result.response, result.error)
  const { data } = result
  if (data === undefined || data === null) throw new InvalidResponseError('成功回應缺少內容')
  return data
}
