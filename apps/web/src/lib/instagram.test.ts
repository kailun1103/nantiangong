import { describe, expect, it } from 'vitest'
import { instagramHandle } from './instagram'

describe('instagramHandle', () => {
  it('從帳號網址取出 @帳號，忽略 www、結尾斜線與分享參數', () => {
    expect(instagramHandle('https://www.instagram.com/nantiangong/')).toBe('@nantiangong')
    expect(instagramHandle('https://instagram.com/he.guang_daoshi?igsh=abc123')).toBe('@he.guang_daoshi')
    expect(instagramHandle('https://m.instagram.com/temple')).toBe('@temple')
  })

  it('看不出帳號時顯示去掉 https:// 的網址', () => {
    expect(instagramHandle('https://www.instagram.com/p/ABC123/')).toBe('www.instagram.com/p/ABC123')
    expect(instagramHandle('https://www.instagram.com/')).toBe('www.instagram.com')
    expect(instagramHandle('https://example.com/nantiangong')).toBe('example.com/nantiangong')
    expect(instagramHandle('not a url')).toBe('not a url')
  })
})
