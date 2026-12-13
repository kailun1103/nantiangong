import { describe, expect, it } from 'vitest'
import { parseFragmentToken } from './useFragmentToken'

/*
 * 重設密碼、接受邀請信件的連結把一次性 token 放在網址 fragment（#token=…），不會送到伺服器。
 * token 由 API 以 base64url 產生（含 - 與 _）；缺少或空白時頁面顯示「連結無效」。
 */

describe('parseFragmentToken', () => {
  it('取出 #token= 的值（有無 # 都可以），保留 base64url 的 - 與 _', () => {
    expect(parseFragmentToken('#token=Ab-_9xYz')).toBe('Ab-_9xYz')
    expect(parseFragmentToken('token=Ab-_9xYz')).toBe('Ab-_9xYz')
  })

  it('信件以 encodeURIComponent 編碼的 token 會被還原', () => {
    expect(parseFragmentToken(`#token=${encodeURIComponent('abc=def')}`)).toBe('abc=def')
  })

  it('與其他參數並存時只取 token，並去除前後空白', () => {
    expect(parseFragmentToken('#from=mail&token=%20abc123%20')).toBe('abc123')
  })

  it('沒有 token、token 為空或只有空白時回 null（顯示連結無效）', () => {
    expect(parseFragmentToken('')).toBeNull()
    expect(parseFragmentToken('#')).toBeNull()
    expect(parseFragmentToken('#token=')).toBeNull()
    expect(parseFragmentToken('#token=%20%20')).toBeNull()
    expect(parseFragmentToken('#other=abc')).toBeNull()
  })
})
