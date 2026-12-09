import { describe, expect, it } from 'vitest'
import { maskEmail } from './mask-email'

describe('maskEmail', () => {
  it('保留第一個字元與網域', () => {
    expect(maskEmail('alice@example.com')).toBe('a***@example.com')
    expect(maskEmail('a@example.com')).toBe('a***@example.com')
    expect(maskEmail('王小明@例子.台灣')).toBe('王***@例子.台灣')
  })

  it('不像 email 的字串整個遮蔽', () => {
    expect(maskEmail('not-an-email')).toBe('***')
    expect(maskEmail('@example.com')).toBe('***')
  })
})
