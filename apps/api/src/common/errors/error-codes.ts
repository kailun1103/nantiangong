// API 錯誤碼與預設 HTTP 狀態、訊息。前端以 code 判斷行為，message 給使用者閱讀。
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'BAD_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'CSRF_INVALID',
  'NOT_FOUND',
  'CONFLICT',
  'SLOT_FULL',
  'SLOT_CLOSED',
  'SERVICE_UNAVAILABLE',
  'INVALID_TRANSITION',
  'EDIT_CONFLICT',
  'IDEMPOTENCY_CONFLICT',
  'MEDIA_IN_USE',
  'CONTENT_IN_USE',
  'LAST_SUPERVISOR',
  'SLOT_OVERLAP',
  'MEDIA_NOT_READY',
  'PUBLISH_BLOCKED',
  'MAINTENANCE_LOCKED',
  'TOKEN_INVALID',
  'MAIL_DELIVERY_FAILED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'DEPENDENCY_UNAVAILABLE',
  'SLOT_BLOCKED',
  'SLOT_IN_USE',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

export const ERROR_HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  VALIDATION_ERROR: 400,
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  CSRF_INVALID: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  SLOT_FULL: 409,
  SLOT_CLOSED: 409,
  // 服務未發布、暫停或不接受該時段；屬業務衝突，不是 503
  SERVICE_UNAVAILABLE: 409,
  INVALID_TRANSITION: 409,
  EDIT_CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  MEDIA_IN_USE: 409,
  // 內容仍被公開內容引用（首頁精選、宮廟主祀等），不能下架或封存
  CONTENT_IN_USE: 409,
  LAST_SUPERVISOR: 409,
  // 時段時間與既有時段重疊（所有服務共用同一接待資源，資料庫 EXCLUDE 限制跨服務一起算）
  SLOT_OVERLAP: 409,
  // 引用的媒體尚未處理完成或已移入回收
  MEDIA_NOT_READY: 409,
  // 發布前檢查未通過，fieldErrors 列出缺漏
  PUBLISH_BLOCKED: 422,
  // 備份或還原等維護作業進行中
  MAINTENANCE_LOCKED: 409,
  // 邀請或重設密碼的 token 無效、過期或已使用
  TOKEN_INVALID: 400,
  // SMTP 寄送失敗；資料已保存，可稍後重寄
  MAIL_DELIVERY_FAILED: 502,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  // 資料庫等必要依賴暫時無法使用
  DEPENDENCY_UNAVAILABLE: 503,
  // 時段時間與內部行程重疊，不能建立或移入
  SLOT_BLOCKED: 409,
  // 時段有預約紀錄，不能刪除（可改為關閉）
  SLOT_IN_USE: 409,
}

export const DEFAULT_ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = {
  VALIDATION_ERROR: '輸入資料有誤，請檢查欄位',
  BAD_REQUEST: '請求格式不正確',
  UNAUTHENTICATED: '請先登入',
  FORBIDDEN: '沒有執行此操作的權限',
  CSRF_INVALID: '安全驗證失敗，請重新整理頁面後再試',
  NOT_FOUND: '找不到指定的資料',
  CONFLICT: '資料與目前狀態衝突，請重新整理後再試',
  SLOT_FULL: '此時段名額已滿，請重新選擇',
  SLOT_CLOSED: '此時段已不開放申請，請重新選擇',
  SERVICE_UNAVAILABLE: '此服務目前不開放預約',
  INVALID_TRANSITION: '目前狀態不允許此操作',
  EDIT_CONFLICT: '資料已被其他人更新，請重新載入後再編輯',
  IDEMPOTENCY_CONFLICT: '此請求識別碼已用於不同內容，請重新送出',
  MEDIA_IN_USE: '此媒體仍被內容引用，無法刪除',
  CONTENT_IN_USE: '此內容仍被公開內容引用，請先更新引用來源後再操作',
  LAST_SUPERVISOR: '必須至少保留一位啟用中的管理員',
  SLOT_OVERLAP: '此時間與既有時段重疊',
  MEDIA_NOT_READY: '圖片尚未處理完成或已移除，請重新選擇',
  PUBLISH_BLOCKED: '尚有必填內容未完成，暫時無法發布',
  MAINTENANCE_LOCKED: '系統維護作業進行中，請稍後再試',
  TOKEN_INVALID: '連結已失效或已使用，請重新申請',
  MAIL_DELIVERY_FAILED: '信件寄送失敗，請稍後重新寄送',
  PAYLOAD_TOO_LARGE: '上傳或送出的內容過大',
  UNSUPPORTED_MEDIA_TYPE: '不支援的內容格式',
  RATE_LIMITED: '請求過於頻繁，請稍後再試',
  INTERNAL_ERROR: '系統發生錯誤，請稍後再試',
  DEPENDENCY_UNAVAILABLE: '系統暫時無法提供服務，請稍後再試',
  SLOT_BLOCKED: '這段時間有內部行程，不能建立時段',
  SLOT_IN_USE: '此時段有預約紀錄，不能刪除；可以改為關閉',
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && ERROR_CODES.some((code) => code === value)
}
