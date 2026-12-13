import { describe, expect, it } from 'vitest'
import { SLUG_MAX_LENGTH, charCount, isAllowedActionHref, isHttpsUrl, slugProblem } from './validation'

/*
 * 內容編輯的即時提示（後端會再完整驗證，規則與 apps/api 的 content/validation/links.ts 相同）：
 * - 網址代稱：小寫英數與連字號；
 * - CTA、報名連結：只接受站內路徑、tel: 與 https:，擋下 javascript:、協定相對網址與藏有控制字元的網址；
 * - LINE 等外部網址必須是 https。
 */

describe('slugProblem（網址代稱）', () => {
  it('必填時空白要提示；選填時空白可以（由系統自動產生）', () => {
    expect(slugProblem('', true)).toBe('請填寫網址代稱')
    expect(slugProblem('', false)).toBeUndefined()
  })

  it('只能用小寫英數與連字號，連字號不可在開頭、結尾或連續出現', () => {
    expect(slugProblem('spring-ritual-2026', true)).toBeUndefined()
    for (const bad of ['Spring', '春季法會', 'spring_ritual', '-spring', 'spring-', 'spring--ritual', 'spring ritual']) {
      expect(slugProblem(bad, true)).toContain('小寫英文字母')
    }
  })

  it(`最多 ${SLUG_MAX_LENGTH} 字`, () => {
    expect(slugProblem('a'.repeat(SLUG_MAX_LENGTH), true)).toBeUndefined()
    expect(slugProblem('a'.repeat(SLUG_MAX_LENGTH + 1), true)).toContain(String(SLUG_MAX_LENGTH))
  })
})

describe('charCount', () => {
  it('以字元計算，罕用字與 emoji 算 1 字', () => {
    expect(charCount('南天宮')).toBe(3)
    expect(charCount('𡘙😀')).toBe(2)
  })

  it('與後端 MaxLength 相同：接在字後的異體字選擇符（❤️ 的 U+FE0F）不另計', () => {
    expect(charCount('❤️')).toBe(1)
    expect(charCount('南天宮❤️')).toBe(4)
    expect(charCount('葛︎')).toBe(1)
  })
})

describe('isAllowedActionHref（CTA、報名連結）', () => {
  it('接受站內路徑、tel: 與 https 網址', () => {
    expect(isAllowedActionHref('/appointment?service=buyun-jigai')).toBe(true)
    expect(isAllowedActionHref('tel:+886-2-2345-6789')).toBe(true)
    expect(isAllowedActionHref('tel:0965393245')).toBe(true)
    expect(isAllowedActionHref('https://forms.example.com/signup')).toBe(true)
  })

  it('擋下可執行程式或導向外站的寫法', () => {
    expect(isAllowedActionHref('javascript:alert(1)')).toBe(false)
    expect(isAllowedActionHref('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isAllowedActionHref('//evil.example/path')).toBe(false)
    expect(isAllowedActionHref('/\\evil.example/path')).toBe(false)
    expect(isAllowedActionHref('http://example.com')).toBe(false)
    expect(isAllowedActionHref('https://user:pass@example.com')).toBe(false)
  })

  it('擋下空白、前後空格、控制字元與過長的網址', () => {
    expect(isAllowedActionHref('')).toBe(false)
    expect(isAllowedActionHref(' /about')).toBe(false)
    expect(isAllowedActionHref('/about us')).toBe(false)
    expect(isAllowedActionHref('java\tscript:alert(1)')).toBe(false)
    expect(isAllowedActionHref('https://example.com/\u007f')).toBe(false)
    expect(isAllowedActionHref(`/${'a'.repeat(2048)}`)).toBe(false)
  })

  it('tel: 只能是電話號碼', () => {
    expect(isAllowedActionHref('tel:')).toBe(false)
    expect(isAllowedActionHref('tel:12')).toBe(false)
    expect(isAllowedActionHref('tel:0912abc')).toBe(false)
  })
})

describe('isHttpsUrl（LINE、社群帳號網址）', () => {
  it('只接受 https 的完整網址', () => {
    expect(isHttpsUrl('https://line.me/R/ti/p/@nantiangong')).toBe(true)
    expect(isHttpsUrl('http://line.me/R/ti/p/@nantiangong')).toBe(false)
    expect(isHttpsUrl('line.me/R/ti/p/@nantiangong')).toBe(false)
    expect(isHttpsUrl('/about')).toBe(false)
  })

  it('擋下帳密、前後空白與控制字元', () => {
    expect(isHttpsUrl('https://user:pass@line.me/')).toBe(false)
    expect(isHttpsUrl(' https://line.me/')).toBe(false)
    expect(isHttpsUrl('https://line.me/\n')).toBe(false)
    expect(isHttpsUrl('')).toBe(false)
  })

  it('與後端相同：網址最長 2048 字（以 String#length 計）', () => {
    const base = 'https://line.me/'
    expect(isHttpsUrl(`${base}${'a'.repeat(2048 - base.length)}`)).toBe(true)
    expect(isHttpsUrl(`${base}${'a'.repeat(2049 - base.length)}`)).toBe(false)
  })
})
