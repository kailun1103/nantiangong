// Session Cookie 名稱；web proxy 需原樣轉送
export const SESSION_COOKIE_NAME = 'ntg.sid'

// connect-pg-simple 使用的資料表（由 migration 建立，不自動建表）
export const SESSION_TABLE_NAME = 'admin_sessions'

// 登入後 8 小時絕對期限，不因活動延長
export const SESSION_ABSOLUTE_TTL_MS = 8 * 60 * 60 * 1000

// 前端送出變更請求時附帶的 CSRF 標頭
export const CSRF_HEADER = 'X-CSRF-Token'

// 登入密碼長度上限，避免超長輸入造成雜湊負擔；新密碼規則由帳號模組定義
export const PASSWORD_MAX_LENGTH = 256

export const INVALID_CREDENTIALS_MESSAGE = '電子郵件或密碼不正確'
