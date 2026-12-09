/* 前端提示用的欄位檢查；後端會再完整驗證（含唯一性） */

export const SLUG_MAX_LENGTH = 80
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function slugProblem(value: string, required: boolean): string | undefined {
  if (!value) return required ? '請填寫網址代稱' : undefined
  if (value.length > SLUG_MAX_LENGTH) return `網址代稱請在 ${SLUG_MAX_LENGTH} 字以內`
  if (!SLUG_PATTERN.test(value)) return '只能使用小寫英文字母、數字與連字號（-），不可在開頭或結尾使用連字號'
  return undefined
}

/** 以字元（非 UTF-16 單位）計算字數 */
export function charCount(value: string): number {
  return [...value].length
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
  if (!href || href !== href.trim() || href.length > 2048 || hasControlChars(href)) return false
  if (href.startsWith('/')) return !PROTOCOL_RELATIVE.test(href) && !/\s/.test(href)
  if (href.startsWith('tel:')) return TEL_PATTERN.test(href)
  try {
    const url = new URL(href)
    return url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

/** LINE 等外部網址：必須是 https */
export function isHttpsUrl(href: string): boolean {
  if (!href || href !== href.trim() || hasControlChars(href)) return false
  try {
    const url = new URL(href)
    return url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
  } catch {
    return false
  }
}
