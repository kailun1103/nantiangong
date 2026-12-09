import { describe, expect, it } from 'vitest'
import { exceedsJsonDepth, MAX_JSON_DEPTH } from './json-depth'

function nested(depth: number): string {
  return `${'['.repeat(depth)}${']'.repeat(depth)}`
}

describe('exceedsJsonDepth', () => {
  it('上限以內通過、超過即拒絕（物件與陣列都算一層）', () => {
    expect(exceedsJsonDepth(Buffer.from(nested(MAX_JSON_DEPTH)))).toBe(false)
    expect(exceedsJsonDepth(Buffer.from(nested(MAX_JSON_DEPTH + 1)))).toBe(true)
    expect(exceedsJsonDepth(Buffer.from('{"a":{"b":[{"c":1}]}}'), 4)).toBe(false)
    expect(exceedsJsonDepth(Buffer.from('{"a":{"b":[{"c":{}}]}}'), 4)).toBe(true)
  })

  it('字串內的括號、跳脫引號與中文不影響計算', () => {
    const text = JSON.stringify({ note: `[[[[{{{{ \\" " 中文「括號」]]]]`, list: ['[', '{', '\\'] })
    expect(exceedsJsonDepth(Buffer.from(text), 2)).toBe(false)
  })

  it('上萬層也不會因遞迴爆堆疊', () => {
    expect(exceedsJsonDepth(Buffer.from(nested(50_000)))).toBe(true)
  })
})
