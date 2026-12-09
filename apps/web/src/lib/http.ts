/** 後台、預覽等私人頁面的回應標頭：不快取、不被索引 */
export const PRIVATE_PAGE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
} as const

/** 公開頁第一階段採保守策略：每次請求都重新產生，發布後下一次請求即讀到新版本 */
export const PUBLIC_PAGE_HEADERS = {
  'Cache-Control': 'no-store',
} as const
