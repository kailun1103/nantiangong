import { describe, expect, it } from 'vitest'
import { facebookName } from './facebook'

describe('facebookName', () => {
  it('從專頁網址取出 @名稱，忽略 www、手機版網域、結尾斜線與分享參數', () => {
    expect(facebookName('https://www.facebook.com/nantiangong/')).toBe('@nantiangong')
    expect(facebookName('https://m.facebook.com/he.guang.daoshi?mibextid=abc')).toBe('@he.guang.daoshi')
    expect(facebookName('https://facebook.com/temple123/posts/456')).toBe('@temple123')
    expect(facebookName('https://fb.com/nantiangong')).toBe('@nantiangong')
  })

  it('看不出專頁名稱時顯示去掉 https:// 的網址', () => {
    expect(facebookName('https://www.facebook.com/profile.php?id=100064000000000')).toBe('www.facebook.com/profile.php?id=100064000000000')
    expect(facebookName('https://www.facebook.com/share/1AbCdEf/')).toBe('www.facebook.com/share/1AbCdEf')
    expect(facebookName('https://www.facebook.com/groups/temple/')).toBe('www.facebook.com/groups/temple')
    expect(facebookName('https://www.facebook.com/')).toBe('www.facebook.com')
    expect(facebookName('https://www.facebook.com/abc')).toBe('www.facebook.com/abc')
    expect(facebookName('https://example.com/nantiangong')).toBe('example.com/nantiangong')
    expect(facebookName('not a url')).toBe('not a url')
  })
})
