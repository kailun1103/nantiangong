// 連結的安全檢查。長文連結與 CTA／報名連結規則不同：
// - 長文 link mark：https:、http:、mailto:、tel: 或站內 / 開頭路徑（不可 // 或 /\）
// - CTA、報名連結：只接受站內路徑、tel: 與 https:

export const MAX_URL_LENGTH = 2048

// 協定相對網址：// 或 /\（瀏覽器會當成 //）
const PROTOCOL_RELATIVE = /^\/[/\\]/
const TEL_PATTERN = /^tel:\+?[0-9][0-9-]{2,30}$/

const RICH_TEXT_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'tel:'])

function isSitePath(href: string): boolean {
  return href.startsWith('/') && !PROTOCOL_RELATIVE.test(href) && !/\s/.test(href)
}

function parseUrl(href: string): URL | undefined {
  try {
    return new URL(href)
  } catch {
    return undefined
  }
}

// 含 tab、換行等控制字元（U+0000–U+001F、U+007F）的網址一律拒絕（瀏覽器剝除後可能變成其他網址）
function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function isBasicSafe(href: string): boolean {
  return href.length > 0 && href.length <= MAX_URL_LENGTH && href === href.trim() && !hasControlChars(href)
}

// 長文連結
export function isAllowedRichTextHref(href: string): boolean {
  if (!isBasicSafe(href)) return false
  if (href.startsWith('/')) return isSitePath(href)
  const url = parseUrl(href)
  if (url === undefined || !RICH_TEXT_PROTOCOLS.has(url.protocol)) return false
  if ((url.protocol === 'https:' || url.protocol === 'http:') && url.hostname === '') return false
  return true
}

// CTA、報名連結：站內路徑、tel:、https:
export function isAllowedActionHref(href: string): boolean {
  if (!isBasicSafe(href)) return false
  if (href.startsWith('/')) return isSitePath(href)
  if (href.startsWith('tel:')) return TEL_PATTERN.test(href)
  const url = parseUrl(href)
  return url !== undefined && url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
}

// LINE 等必須是 https 的外部網址
export function isHttpsUrl(href: string): boolean {
  if (!isBasicSafe(href)) return false
  const url = parseUrl(href)
  return url !== undefined && url.protocol === 'https:' && url.hostname !== '' && url.username === '' && url.password === ''
}
