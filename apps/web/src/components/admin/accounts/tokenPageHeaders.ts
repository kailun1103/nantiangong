import { PRIVATE_PAGE_HEADERS } from '../../../lib/http'

/**
 * 含一次性 token 的頁面（重設密碼、接受邀請）的回應標頭：
 * 合併 AdminRoot 的標頭並確保 no-store、noindex，另加 Referrer-Policy: no-referrer。
 */
export function tokenPageHeaders(parentHeaders: Headers): Headers {
  const merged = new Headers(parentHeaders)
  for (const [name, value] of Object.entries(PRIVATE_PAGE_HEADERS)) merged.set(name, value)
  merged.set('Referrer-Policy', 'no-referrer')
  return merged
}
