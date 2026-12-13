import { describe, expect, it } from 'vitest'
import { ApiError, InvalidResponseError, NetworkError } from './errors'
import { unwrap, unwrapEmpty } from './result'

/*
 * openapi-fetch 的 { data } / { error } 統一成「成功回資料、失敗丟錯誤」：
 * 非 2xx → ApiError（保留錯誤代碼）；連線失敗 → NetworkError；取消請求保持原樣；成功卻沒有內容 → InvalidResponseError。
 */

const ok = (data: unknown, status = 200) => Promise.resolve({ data, response: new Response(null, { status }) })
const failed = (status: number, error: unknown, headers: Record<string, string> = {}) =>
  Promise.resolve({ error, response: new Response(null, { status, headers }) })

describe('unwrap', () => {
  it('成功時回傳內容', async () => {
    await expect(unwrap(ok({ data: { id: 'u-1' } }))).resolves.toEqual({ data: { id: 'u-1' } })
  })

  it('成功卻沒有內容視為前後端契約錯誤', async () => {
    await expect(unwrap(ok(undefined))).rejects.toBeInstanceOf(InvalidResponseError)
    await expect(unwrap(ok(null))).rejects.toBeInstanceOf(InvalidResponseError)
  })

  it('非 2xx 轉成 ApiError，保留錯誤代碼、訊息、欄位錯誤與 requestId', async () => {
    const error: unknown = await unwrap(
      failed(401, { error: { code: 'UNAUTHENTICATED', message: '請先登入', fieldErrors: {}, requestId: 'req-1' } }),
    ).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED', message: '請先登入', requestId: 'req-1' })
  })

  it('代理回的 502 純文字也轉成可顯示的 ApiError', async () => {
    await expect(unwrap(failed(502, 'Bad Gateway', { 'x-request-id': 'rid' }))).rejects.toMatchObject({
      status: 502,
      code: 'HTTP_502',
      requestId: 'rid',
    })
  })

  it('連線失敗轉成 NetworkError；取消請求保持原樣（讓查詢可辨識為取消）', async () => {
    await expect(unwrap(Promise.reject(new TypeError('fetch failed')))).rejects.toBeInstanceOf(NetworkError)
    const abort = new DOMException('The operation was aborted.', 'AbortError')
    await expect(unwrap(Promise.reject(abort))).rejects.toBe(abort)
  })
})

describe('unwrapEmpty', () => {
  it('204 等沒有內容的成功回應視為成功', async () => {
    await expect(unwrapEmpty(ok(undefined, 204))).resolves.toBeUndefined()
  })

  it('失敗時同樣丟出 ApiError', async () => {
    await expect(unwrapEmpty(failed(403, { error: { code: 'FORBIDDEN', message: '沒有權限' } }))).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    })
  })
})
