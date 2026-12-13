import { textLength } from '../../../../lib/textLength'

/* 前端提示用的欄位檢查；後端會再完整驗證（含唯一性） */

export const SLUG_MAX_LENGTH = 80
/** 網址長度上限，與後端 content/validation/links.ts 的 MAX_URL_LENGTH 相同（以 String#length 計） */
export const MAX_URL_LENGTH = 2048
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function slugProblem(value: string, required: boolean): string | undefined {
  if (!value) return required ? '請填寫網址代稱' : undefined
  if (value.length > SLUG_MAX_LENGTH) return `網址代稱請在 ${SLUG_MAX_LENGTH} 字以內`
  if (!SLUG_PATTERN.test(value)) return '只能使用小寫英文字母、數字與連字號（-），不可在開頭或結尾使用連字號'
  return undefined
}

/**
 * 字數：算法與後端的 MaxLength 相同（見 lib/textLength）。罕用字、emoji 算 1 字，
 * 接在字後的異體字選擇符（❤️ 的 U+FE0F）不另計。
 */
export function charCount(value: string): number {
  return textLength(value)
}

const TEL_PATTERN = /^tel:\+?[0-9][0-9-]{2,30}$/
// //example.com 與 /\example.com 會被瀏覽器當成協定相對網址
const PROTOCOL_RELATIVE = /^\/[/\\]/

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/** CTA、報名連結：只接受站內路徑（/ 開頭）、tel: 與 https:（與後端規則相同） */
export function isAllowedActionHref(href: string): boolean {
  if (!href || href !== href.trim() || href.length > MAX_URL_LENGTH || hasControlChars(href)) return false
  if (href.startsWith('/')) return !PROTOCOL_RELATIVE.test(href) && !/\s/.test(href)
  if (href.startsWith('tel:')) return TEL_PATTERN.test(href)
  try {
    const url = new URL(href)
    return url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

/** LINE 等外部網址：必須是 https（與後端規則相同，含 2048 字上限） */
export function isHttpsUrl(href: string): boolean {
  if (!href || href !== href.trim() || href.length > MAX_URL_LENGTH || hasControlChars(href)) return false
  try {
    const url = new URL(href)
    return url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}
