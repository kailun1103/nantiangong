import { describe, expect, it } from 'vitest'
import {
  ApiError,
  InvalidResponseError,
  NetworkError,
  getErrorMessage,
  isApiError,
  isForbidden,
  isNotFound,
  isUnauthenticated,
  normalizeFieldErrors,
  readResponseBody,
  toApiError,
  toTransportError,
} from './errors'

/*
 * API 錯誤的統一處理（csrf.test.ts 已涵蓋基本格式與巢狀 fieldErrors）：
 * 這裡補上各狀態碼的預設訊息、401／403／404 的判斷（登入閘門與無權限畫面依此決定）、
 * 回應內容的讀取，以及傳輸錯誤的轉換。
 */

const responseOf = (status: number, headers: Record<string, string> = {}) => new Response(null, { status, headers })

describe('toApiError：沒有標準錯誤格式時的預設訊息', () => {
  it.each([
    [401, '登入已過期，請重新登入。'],
    [403, '沒有權限執行這個操作。'],
    [404, '找不到這筆資料，可能已被刪除或移動。'],
    [409, '資料已被其他人更新，請重新整理後再試。'],
    [413, '檔案太大，無法上傳。'],
    [429, '操作太頻繁，請稍候再試。'],
    [500, '系統暫時無法處理，請稍後再試。'],
    [503, '系統暫時無法處理，請稍後再試。'],
    [418, '請求失敗（418），請稍後再試。'],
  ])('%i → %s', (status, message) => {
    const error = toApiError(responseOf(status), undefined)
    expect(error).toMatchObject({ status, code: `HTTP_${status}`, message })
    expect(error.fieldErrors).toEqual({})
  })

  it('錯誤物件缺少代碼或訊息時用預設值；沒有 requestId 時取回應標頭', () => {
    const error = toApiError(responseOf(403, { 'X-Request-Id': 'from-header' }), { error: { code: '', message: '' } })
    expect(error).toMatchObject({ code: 'HTTP_403', message: '沒有權限執行這個操作。', requestId: 'from-header' })
  })
})

describe('normalizeFieldErrors', () => {
  it('接受 [{ field, message }] 與 [{ path, message }]，同一欄位只取第一則', () => {
    expect(
      normalizeFieldErrors([
        { field: 'email', message: 'Email 格式不正確' },
        { field: 'email', message: '第二則' },
        { path: 'contact.phone', message: '電話格式不正確' },
        { field: 'ignored' },
        'not-an-object',
      ]),
    ).toEqual({ email: 'Email 格式不正確', 'contact.phone': '電話格式不正確' })
  })

  it('不是物件或陣列時回傳空物件；異常深的巢狀不會無限遞迴', () => {
    expect(normalizeFieldErrors(null)).toEqual({})
    expect(normalizeFieldErrors('錯誤')).toEqual({})
    let deep: Record<string, unknown> = { leaf: ['太深'] }
    for (let i = 0; i < 40; i += 1) deep = { nested: deep }
    expect(normalizeFieldErrors(deep)).toEqual({})
  })
})

describe('錯誤種類判斷', () => {
  const api = (status: number) => new ApiError({ status, code: `HTTP_${status}`, message: '' })

  it('401 → 未登入或登入失效；403 → 沒有權限；404 → 找不到', () => {
    expect(isUnauthenticated(api(401))).toBe(true)
    expect(isUnauthenticated(api(403))).toBe(false)
    expect(isForbidden(api(403))).toBe(true)
    expect(isForbidden(api(401))).toBe(false)
    expect(isNotFound(api(404))).toBe(true)
    expect(isNotFound(api(410))).toBe(false)
  })

  it('不是 ApiError 的錯誤一律為 false（例如網路錯誤不會被當成登出）', () => {
    const network = new NetworkError(new TypeError('fetch failed'))
    expect(isApiError(network)).toBe(false)
    expect(isUnauthenticated(network)).toBe(false)
    expect(isForbidden({ status: 403 })).toBe(false)
    expect(isApiError(api(500))).toBe(true)
  })
})

describe('getErrorMessage', () => {
  it('本模組的錯誤顯示其訊息', () => {
    expect(getErrorMessage(new ApiError({ status: 409, code: 'X', message: '伺服器說明' }))).toBe('伺服器說明')
    expect(getErrorMessage(new NetworkError(new TypeError('x')))).toContain('無法連線到伺服器')
    expect(getErrorMessage(new InvalidResponseError('缺少 data'))).toBe('系統回應格式不正確：缺少 data')
  })

  it('其他錯誤不把內部細節顯示給使用者', () => {
    expect(getErrorMessage(new Error('Cannot read properties of undefined'))).toBe('發生未預期的錯誤，請稍後再試。')
    expect(getErrorMessage('字串')).toBe('發生未預期的錯誤，請稍後再試。')
  })
})

describe('toTransportError', () => {
  it('取消與逾時保持原樣', () => {
    const abort = new DOMException('aborted', 'AbortError')
    const timeout = new DOMException('timeout', 'TimeoutError')
    expect(toTransportError(abort)).toBe(abort)
    expect(toTransportError(timeout)).toBe(timeout)
  })

  it('fetch 的 TypeError 轉成 NetworkError（保留原因）；已轉換過的錯誤與其他錯誤原樣傳回', () => {
    const cause = new TypeError('fetch failed')
    const converted = toTransportError(cause)
    expect(converted).toBeInstanceOf(NetworkError)
    expect(converted).toMatchObject({ cause })
    const api = new ApiError({ status: 500, code: 'X', message: '' })
    expect(toTransportError(api)).toBe(api)
    const other = new RangeError('x')
    expect(toTransportError(other)).toBe(other)
  })
})

describe('readResponseBody', () => {
  const body = (text: string, status: number, contentType?: string) =>
    new Response(text, { status, headers: contentType ? { 'Content-Type': contentType } : {} })

  it('204、Content-Length 0 或空內容回 undefined', async () => {
    expect(await readResponseBody(new Response(null, { status: 204 }))).toBeUndefined()
    expect(await readResponseBody(new Response('', { status: 200, headers: { 'Content-Length': '0' } }))).toBeUndefined()
    expect(await readResponseBody(body('', 200, 'application/json'))).toBeUndefined()
  })

  it('JSON 解析成物件；非 JSON 回傳純文字', async () => {
    expect(await readResponseBody(body('{"data":{"ok":true}}', 200, 'application/json; charset=utf-8'))).toEqual({ data: { ok: true } })
    expect(await readResponseBody(body('Bad Gateway', 502, 'text/plain'))).toBe('Bad Gateway')
  })

  it('JSON 壞掉：錯誤回應改回純文字（仍可顯示錯誤），成功回應視為契約錯誤', async () => {
    expect(await readResponseBody(body('{broken', 500, 'application/json'))).toBe('{broken')
    await expect(readResponseBody(body('{broken', 200, 'application/json'))).rejects.toBeInstanceOf(InvalidResponseError)
  })
})
