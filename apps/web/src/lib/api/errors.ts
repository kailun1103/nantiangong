/*
 * API 錯誤統一格式。
 * API 回應：{ error: { code, message, fieldErrors, requestId } }
 * - ApiError：伺服器有回應但狀態非 2xx（含代理回的 502）。
 * - NetworkError：請求根本沒有送達（離線、DNS、連線被拒）。
 * - InvalidResponseError：成功回應但格式不符預期，屬於前後端契約錯誤。
 */

/** 欄位錯誤：欄位名稱 → 顯示給使用者的訊息 */
export type FieldErrors = Record<string, string>

interface ApiErrorInit {
  status: number
  code: string
  message: string
  fieldErrors?: FieldErrors
  requestId?: string
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fieldErrors: FieldErrors
  readonly requestId: string | undefined

  constructor(init: ApiErrorInit) {
    super(init.message)
    this.name = 'ApiError'
    this.status = init.status
    this.code = init.code
    this.fieldErrors = init.fieldErrors ?? {}
    this.requestId = init.requestId
  }
}

export class NetworkError extends Error {
  constructor(cause: unknown) {
    super('無法連線到伺服器，請確認網路連線後再試一次。', { cause })
    this.name = 'NetworkError'
  }
}

export class InvalidResponseError extends Error {
  constructor(detail: string) {
    super(`系統回應格式不正確：${detail}`)
    this.name = 'InvalidResponseError'
  }
}

const DEFAULT_MESSAGES: Record<number, string> = {
  400: '送出的資料有誤，請檢查後再試一次。',
  401: '登入已過期，請重新登入。',
  403: '沒有權限執行這個操作。',
  404: '找不到這筆資料，可能已被刪除或移動。',
  409: '資料已被其他人更新，請重新整理後再試。',
  413: '檔案太大，無法上傳。',
  422: '送出的資料有誤，請檢查後再試一次。',
  429: '操作太頻繁，請稍候再試。',
}

function defaultMessage(status: number): string {
  if (DEFAULT_MESSAGES[status]) return DEFAULT_MESSAGES[status]
  if (status >= 500) return '系統暫時無法處理，請稍後再試。'
  return `請求失敗（${status}），請稍後再試。`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * fieldErrors 可能是 { 欄位: 訊息 }、{ 欄位: [訊息…] } 或 [{ field, message }]；
 * API 的巢狀欄位錯誤（{ contact: { phone: [...] } }、{ items: { '0': { name: [...] } } }）
 * 攤平成以點分隔的路徑（contact.phone、items.0.name）。統一成每個欄位一則訊息，表單可直接顯示。
 */
export function normalizeFieldErrors(value: unknown): FieldErrors {
  const result: FieldErrors = {}
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!isRecord(item)) continue
      const field = typeof item.field === 'string' ? item.field : typeof item.path === 'string' ? item.path : undefined
      if (field && typeof item.message === 'string' && !result[field]) result[field] = item.message
    }
    return result
  }
  collectFieldErrors(value, '', result)
  return result
}

/** 巢狀深度上限；正常的表單欄位不會超過，避免異常回應造成過深遞迴 */
const MAX_FIELD_ERROR_DEPTH = 16

function collectFieldErrors(value: unknown, prefix: string, result: FieldErrors, depth = 0): void {
  if (!isRecord(value) || depth > MAX_FIELD_ERROR_DEPTH) return
  for (const [key, messages] of Object.entries(value)) {
    const field = prefix ? `${prefix}.${key}` : key
    if (typeof messages === 'string') {
      // 空字串也保留：部分錯誤以鍵名本身為資訊（例如 CONTENT_IN_USE 的引用來源）
      if (!Object.hasOwn(result, field)) result[field] = messages
    } else if (Array.isArray(messages)) {
      const first = messages.find((m): m is string => typeof m === 'string')
      if (first && !Object.hasOwn(result, field)) result[field] = first
    } else {
      collectFieldErrors(messages, field, result, depth + 1)
    }
  }
}

/** 由錯誤回應建立 ApiError；body 可能是解析後的 JSON、純文字或空值 */
export function toApiError(response: Response, body: unknown): ApiError {
  const headerRequestId = response.headers.get('x-request-id') ?? undefined
  const payload = isRecord(body) && isRecord(body.error) ? body.error : undefined
  if (!payload) {
    return new ApiError({
      status: response.status,
      code: `HTTP_${response.status}`,
      message: defaultMessage(response.status),
      requestId: headerRequestId,
    })
  }
  return new ApiError({
    status: response.status,
    code: typeof payload.code === 'string' && payload.code ? payload.code : `HTTP_${response.status}`,
    message: typeof payload.message === 'string' && payload.message ? payload.message : defaultMessage(response.status),
    fieldErrors: normalizeFieldErrors(payload.fieldErrors),
    requestId: typeof payload.requestId === 'string' ? payload.requestId : headerRequestId,
  })
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')
}

/**
 * fetch 丟出的例外轉換：取消請求保持原樣（TanStack Query 需要辨識），
 * 其他 TypeError 等傳輸錯誤轉成 NetworkError；已是本模組錯誤的直接傳回。
 */
export function toTransportError(error: unknown): unknown {
  if (isAbortError(error)) return error
  if (error instanceof ApiError || error instanceof NetworkError || error instanceof InvalidResponseError) return error
  if (error instanceof TypeError) return new NetworkError(error)
  return error
}

/** 讀取回應內容：204 或空內容回 undefined；JSON 解析失敗視為契約錯誤 */
export async function readResponseBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.headers.get('content-length') === '0') return undefined
  const text = await response.text()
  if (!text) return undefined
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('json')) return text
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed
  } catch {
    if (!response.ok) return text
    throw new InvalidResponseError('JSON 無法解析')
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

/** 未登入或登入已失效 */
export function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

export function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403
}

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

/** 給畫面顯示的錯誤訊息 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof NetworkError || error instanceof InvalidResponseError) return error.message
  return '發生未預期的錯誤，請稍後再試。'
}
