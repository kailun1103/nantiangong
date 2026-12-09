/*
 * 長文連結的安全檢查（與後端 validator 相同的 allowlist）：
 * - 絕對網址只接受 https:、http:、mailto:、tel:；
 * - 站內路徑必須以單一 / 開頭，不可是 //（協定相對網址）或 /\（瀏覽器會當成 //）；
 * - 含控制字元（含 tab、換行）一律拒絕，避免瀏覽器剝除後變成其他網址。
 * 後端已驗證過，前台仍再檢查一次，資料庫被改動或舊資料也不會輸出危險連結。
 */

const ALLOWED_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'tel:'])
const PROTOCOL_RELATIVE = /^\/[/\\]/

/** 是否含控制字元（U+0000–U+001F、U+007F） */
export function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export type SafeLink = { href: string; external: boolean }

/** 通過檢查回傳可輸出的連結；不安全或格式錯誤回 null（呼叫端改輸出純文字） */
export function toSafeLink(raw: unknown): SafeLink | null {
  if (typeof raw !== 'string') return null
  const href = raw.trim()
  if (!href || href.length > 2048 || hasControlChars(href)) return null

  if (href.startsWith('/')) {
    if (PROTOCOL_RELATIVE.test(href)) return null
    return { href, external: false }
  }

  let url: URL
  try {
    url = new URL(href)
  } catch {
    // 不是完整網址也不是站內路徑（例如相對路徑 foo/bar、未知格式）
    return null
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) return null
  if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.hostname) return null
  return { href, external: url.protocol === 'https:' || url.protocol === 'http:' }
}
