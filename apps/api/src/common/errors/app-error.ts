import { DEFAULT_ERROR_MESSAGES, ERROR_HTTP_STATUS, type ErrorCode } from './error-codes'

// 巢狀欄位錯誤：葉節點為訊息陣列，例如 { contact: { phone: ['電話格式不正確'] } }
export interface FieldErrors {
  [field: string]: string[] | FieldErrors
}

export interface AppErrorOptions {
  // 給使用者看的訊息；省略時使用錯誤碼的預設訊息
  message?: string
  fieldErrors?: FieldErrors
  // 覆寫 HTTP 狀態；一般不需要，預設依錯誤碼決定
  status?: number
  // 原始錯誤，只寫入伺服器紀錄，不回給前端
  cause?: unknown
}

// 業務錯誤統一用 AppError 拋出，由全域 filter 轉成 { error: { code, message, fieldErrors, requestId } }
// 用法：throw new AppError('SLOT_FULL')、throw new AppError('NOT_FOUND', '找不到此預約')
export class AppError extends Error {
  readonly code: ErrorCode
  readonly status: number
  readonly fieldErrors: FieldErrors

  constructor(code: ErrorCode, messageOrOptions: string | AppErrorOptions = {}) {
    const options: AppErrorOptions =
      typeof messageOrOptions === 'string' ? { message: messageOrOptions } : messageOrOptions
    super(options.message ?? DEFAULT_ERROR_MESSAGES[code], options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'AppError'
    this.code = code
    this.status = options.status ?? ERROR_HTTP_STATUS[code]
    this.fieldErrors = options.fieldErrors ?? {}
  }

  // 單一欄位或巢狀欄位的驗證錯誤；fieldErrors 例：{ email: ['此 email 已被使用'] }
  static validation(fieldErrors: FieldErrors, message?: string): AppError {
    return new AppError('VALIDATION_ERROR', { fieldErrors, message })
  }
}
