import { length } from 'class-validator'
import { normalizeEmail } from '../../common/text/normalize-email'
import { PASSWORD_MAX_LENGTH } from './auth.constants'

// 新密碼規則（設定初始密碼、重設、變更、bootstrap 共用）：長度 10–256，不限制字元組合；
// 不可只有空白、不可與登入 email 相同。依 OWASP／NIST 建議以長度為主，不強制定期更換
export const NEW_PASSWORD_MIN_LENGTH = 10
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

// 顯示名稱：NFC 正規化並去除前後空白後 1–50 字。
// 邀請、主管編輯、本人修改（DTO 的 @Transform(transformDisplayName)）與 bootstrap 都先正規化，
// 再以同一種算法計算字數（isDisplayNameLengthValid、DTO 的 MaxLength），存進資料庫的也是正規化後的值，
// 同一個名稱在各入口的結果相同
export function normalizeDisplayName(value: string): string {
  return value.normalize('NFC').trim()
}

// 字數算法與 DTO 的 MinLength／MaxLength 相同（validator 的 isLength：emoji、罕用字算 1 字，
// 接在字後的 U+FE0E／U+FE0F 不另計）。傳入 normalizeDisplayName 後的值
export function isDisplayNameLengthValid(normalized: string): boolean {
  return length(normalized, 1, DISPLAY_NAME_MAX_LENGTH)
}

// DTO 用：字串先正規化，長度檢查與存進資料庫的是同一個值
export const transformDisplayName = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? normalizeDisplayName(value) : value
