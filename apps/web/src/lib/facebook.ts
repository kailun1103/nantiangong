// Facebook 網址中不是專頁名稱的第一段路徑（個人檔案編號、分享連結、社團、活動、貼文等）
const NON_ACCOUNT_PATHS = new Set([
  'profile.php',
  'people',
  'pages',
  'pg',
  'groups',
  'share',
  'sharer',
  'sharer.php',
  'events',
  'watch',
  'reel',
  'reels',
  'stories',
  'story.php',
  'permalink.php',
  'photo',
  'photo.php',
  'photos',
  'videos',
  'hashtag',
  'marketplace',
  'gaming',
  'search',
  'login',
  'login.php',
  'home.php',
  'friends',
  'messages',
  'notifications',
  'settings',
  'privacy',
  'policies',
  'help',
  'plugins',
  'dialog',
  'business',
])

/** 專頁名稱：英數與句點，至少 5 字（Facebook 的規則） */
const NAME_PATTERN = /^[A-Za-z0-9.]{5,50}$/

function isFacebookHost(host: string): boolean {
  return host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.com' || host === 'www.fb.com'
}

/**
 * 顯示用的專頁名稱：https://www.facebook.com/nantiangong/ → 「@nantiangong」。
 * 看不出名稱時（profile.php?id=…、分享連結、不是 facebook.com 等）改顯示去掉 https:// 的網址。
 */
export function facebookName(url: string): string {
  const fallback = url.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return fallback
  }
  if (!isFacebookHost(parsed.hostname.toLowerCase())) return fallback
  const first = parsed.pathname.split('/').find((segment) => segment !== '') ?? ''
  if (!NAME_PATTERN.test(first) || NON_ACCOUNT_PATHS.has(first.toLowerCase())) return fallback
  return `@${first}`
}
