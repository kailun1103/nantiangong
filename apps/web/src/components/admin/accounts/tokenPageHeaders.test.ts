import { describe, expect, it } from 'vitest'
import { tokenPageHeaders } from './tokenPageHeaders'

/*
 * 含一次性 token 的頁面（重設密碼、接受邀請）：
 * 不快取、不被搜尋引擎收錄，且不把網址（可能含 token）透過 Referer 傳給其他網站。
 */

describe('tokenPageHeaders', () => {
  it('一定是 no-store、noindex，並加上 Referrer-Policy: no-referrer', () => {
    const headers = tokenPageHeaders(new Headers())
    expect(headers.get('Cache-Control')).toBe('no-store')
    expect(headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
    expect(headers.get('Referrer-Policy')).toBe('no-referrer')
  })

  it('保留上層的其他標頭，但上層較寬鬆的快取或 Referrer 設定會被覆寫', () => {
    const parent = new Headers({
      'Cache-Control': 'public, max-age=600',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
    })
    const headers = tokenPageHeaders(parent)
    expect(headers.get('Cache-Control')).toBe('no-store')
    expect(headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(headers.get('X-Frame-Options')).toBe('DENY')
    // 不修改傳入的上層標頭
    expect(parent.get('Cache-Control')).toBe('public, max-age=600')
  })
})
