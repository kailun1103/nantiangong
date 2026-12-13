import { describe, expect, it } from 'vitest'
import { textLength, truncateText } from './textLength'

/*
 * 字數算法要和 API 的 MaxLength（validator 的 isLength，validator 13.15）完全相同。
 * 下表的「後端字數」是用 apps/api 實際使用的 isLength 算出來的；String#length 與 [...value].length 列出來對照。
 */

const CASES: ReadonlyArray<{ name: string; value: string; backend: number; utf16: number; codePoints: number }> = [
  { name: '英數', value: 'abc', backend: 3, utf16: 3, codePoints: 3 },
  { name: '常用中文', value: '南天宮', backend: 3, utf16: 3, codePoints: 3 },
  { name: '罕用字（代理對）', value: '𡘙', backend: 1, utf16: 2, codePoints: 1 },
  { name: 'emoji', value: '😀', backend: 1, utf16: 2, codePoints: 1 },
  { name: '帶 U+FE0F 的 emoji（❤️）', value: '❤️', backend: 1, utf16: 2, codePoints: 2 },
  { name: '帶 U+FE0E 的字', value: '葛︎', backend: 1, utf16: 2, codePoints: 2 },
  { name: '代理對後接 U+FE0F（🏳️）', value: '🏳️', backend: 1, utf16: 3, codePoints: 2 },
  { name: 'ZWJ 組合（👨‍👩‍👧）每個碼位都算', value: '👨‍👩‍👧', backend: 5, utf16: 8, codePoints: 5 },
  { name: '膚色修飾（👍🏽）算 2 字', value: '👍🏽', backend: 2, utf16: 4, codePoints: 2 },
  { name: '連續兩個選擇符只免計第一個', value: 'a️️', backend: 2, utf16: 3, codePoints: 3 },
  { name: '開頭的選擇符要計', value: '️a', backend: 2, utf16: 2, codePoints: 2 },
  { name: '漢字異體字選擇符（U+E0100）要計', value: '葛\u{E0100}', backend: 2, utf16: 3, codePoints: 2 },
  { name: '換行後的選擇符也免計', value: 'a\n️b', backend: 3, utf16: 4, codePoints: 4 },
]

describe('textLength（與後端相同的字數）', () => {
  it.each(CASES)('$name：後端算 $backend 字', ({ value, backend, utf16, codePoints }) => {
    expect(value.length).toBe(utf16)
    expect([...value].length).toBe(codePoints)
    expect(textLength(value)).toBe(backend)
  })

  it('空字串為 0', () => {
    expect(textLength('')).toBe(0)
  })
})

describe('truncateText（截到上限）', () => {
  it('未超過時原樣回傳', () => {
    expect(truncateText('南天宮', 3)).toBe('南天宮')
    expect(truncateText('', 0)).toBe('')
  })

  it('不切開代理對', () => {
    expect(truncateText('𠀋𠀋𠀋', 2)).toBe('𠀋𠀋')
    expect(truncateText('😀😀', 1)).toBe('😀')
  })

  it('保留接在最後一字後、不佔字數的選擇符', () => {
    expect(truncateText('❤️❤️❤️', 2)).toBe('❤️❤️')
    expect(truncateText('a❤️b', 2)).toBe('a❤️')
  })

  it('上限為 0 時回傳空字串', () => {
    expect(truncateText('abc', 0)).toBe('')
  })

  it.each(CASES)('$name：截斷後的字數不超過上限，且已是能保留的最長前綴', ({ value }) => {
    for (let max = 0; max <= textLength(value); max += 1) {
      const result = truncateText(value, max)
      expect(value.startsWith(result)).toBe(true)
      expect(textLength(result)).toBeLessThanOrEqual(max)
      // 再多保留一個碼位就會超過上限（或已是全文）
      const nextChar = [...value.slice(result.length)][0]
      if (nextChar !== undefined) expect(textLength(result + nextChar)).toBeGreaterThan(max)
    }
    expect(truncateText(value, textLength(value))).toBe(value)
  })
})
