import { normalizeEmail } from '../../common/text/normalize-email'
import { PASSWORD_MAX_LENGTH } from './auth.constants'

// 新密碼規則（設定初始密碼、重設、變更、bootstrap 共用）：長度 12–256，不限制字元組合；
// 不可只有空白、不可與登入 email 相同。依 OWASP／NIST 建議以長度為主，不強制定期更換
export const NEW_PASSWORD_MIN_LENGTH = 12
export const NEW_PASSWORD_MAX_LENGTH = PASSWORD_MAX_LENGTH

export const NEW_PASSWORD_LENGTH_MESSAGE = `密碼長度需為 ${NEW_PASSWORD_MIN_LENGTH}–${NEW_PASSWORD_MAX_LENGTH} 個字元`

// 顯示名稱長度（帳號列表、操作紀錄顯示用）
export const DISPLAY_NAME_MAX_LENGTH = 50

// 回傳違反規則的訊息；符合時回傳 undefined。DTO 已檢查長度，這裡處理需要比對其他欄位的規則
export function checkNewPassword(password: string, context: { email?: string } = {}): string | undefined {
  if (password.length < NEW_PASSWORD_MIN_LENGTH || password.length > NEW_PASSWORD_MAX_LENGTH) {
    return NEW_PASSWORD_LENGTH_MESSAGE
  }
  if (password.trim() === '') return '密碼不可只有空白'
  if (context.email !== undefined && normalizeEmail(password) === normalizeEmail(context.email)) {
    return '密碼不可與電子郵件相同'
  }
  return undefined
}

// 顯示名稱：去除前後空白後 1–50 字
export function normalizeDisplayName(value: string): string {
  return value.normalize('NFC').trim()
}
