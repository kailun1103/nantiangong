// Instagram 網址中不是帳號名稱的第一段路徑（貼文、短片、限時動態等）
const NON_ACCOUNT_PATHS = new Set(['p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'direct'])

/** 帳號名稱：英數、底線與句點，最多 30 字（Instagram 的規則） */
const HANDLE_PATTERN = /^[A-Za-z0-9._]{1,30}$/

/**
 * 顯示用的帳號名稱：https://www.instagram.com/nantiangong/?igsh=… → 「@nantiangong」。
 * 看不出帳號時（不是 instagram.com、貼文網址等）改顯示去掉 https:// 的網址。
 */
export function instagramHandle(url: string): string {
  const fallback = url.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return fallback
  }
  const host = parsed.hostname.toLowerCase()
  if (host !== 'instagram.com' && !host.endsWith('.instagram.com')) return fallback
  const first = parsed.pathname.split('/').find((segment) => segment !== '') ?? ''
  if (!HANDLE_PATTERN.test(first) || NON_ACCOUNT_PATHS.has(first.toLowerCase())) return fallback
  return `@${first}`
}
