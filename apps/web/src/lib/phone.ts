/*
 * 台灣電話號碼的正規化與檢查，規則與 API 相同（前後端必須一致，後端仍會重新檢查）：
 * 1. 去掉空白、半形與全形括號、連字號與點；
 * 2. 開頭的 +886 或 886 換成 0；
 * 3. 只保留數字。
 * 有效格式：手機 09 開頭共 10 碼，或市話 02～08 開頭共 9～10 碼。
 * 全形括號要在第 1 步去掉，「（+886）912…」的國碼才會在開頭被辨識（與 API 的 SEPARATORS 相同）。
 */

const SEPARATORS = /[\s()（）.-]/g
const COUNTRY_CODE = /^\+?886/
const NON_DIGITS = /\D/g
const MOBILE = /^09\d{8}$/
const LANDLINE = /^0[2-8]\d{7,8}$/

/** 依共同規則正規化；結果只含數字，可能是空字串 */
export function normalizePhone(value: string): string {
  return value.replace(SEPARATORS, '').replace(COUNTRY_CODE, '0').replace(NON_DIGITS, '')
}

/** 已正規化的號碼是否為有效的台灣手機或市話 */
export function isValidNormalizedPhone(normalized: string): boolean {
  return MOBILE.test(normalized) || LANDLINE.test(normalized)
}

/** 使用者輸入的號碼正規化後是否有效 */
export function isValidPhone(value: string): boolean {
  return isValidNormalizedPhone(normalizePhone(value))
}

/**
 * 顯示用格式：手機 0912-345-678；台北、台中等 2 碼區碼的 10 碼市話 02-2345-6789；
 * 其他市話區碼長度不一，維持原數字，避免分錯位置。
 */
export function formatPhone(value: string): string {
  const normalized = normalizePhone(value)
  if (MOBILE.test(normalized)) return `${normalized.slice(0, 4)}-${normalized.slice(4, 7)}-${normalized.slice(7)}`
  if (/^0[2-8]\d{8}$/.test(normalized)) return `${normalized.slice(0, 2)}-${normalized.slice(2, 6)}-${normalized.slice(6)}`
  return normalized || value.trim()
}

/** 撥號連結（tel:+886…）；號碼無效時回 undefined，畫面改顯示純文字 */
export function phoneHref(value: string): string | undefined {
  const normalized = normalizePhone(value)
  if (!isValidNormalizedPhone(normalized)) return undefined
  return `tel:+886${normalized.slice(1)}`
}
