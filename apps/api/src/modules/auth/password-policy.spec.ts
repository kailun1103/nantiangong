import { describe, expect, it } from 'vitest'
import { checkNewPassword, NEW_PASSWORD_MIN_LENGTH, normalizeDisplayName } from './password-policy'

describe('新密碼規則', () => {
  it('長度不足、只有空白、與 email 相同時拒絕', () => {
    expect(checkNewPassword('a'.repeat(NEW_PASSWORD_MIN_LENGTH - 1))).toBeDefined()
    expect(checkNewPassword(' '.repeat(NEW_PASSWORD_MIN_LENGTH))).toBe('密碼不可只有空白')
    expect(checkNewPassword('Admin@Example.test', { email: 'admin@example.test' })).toBe('密碼不可與電子郵件相同')
    expect(checkNewPassword('x'.repeat(257))).toBeDefined()
  })

  it('長句與中文密碼可接受', () => {
    expect(checkNewPassword('correct horse battery staple')).toBeUndefined()
    expect(checkNewPassword('南天宮後台的一句好記密碼', { email: 'a@b.test' })).toBeUndefined()
  })

  it('顯示名稱去除前後空白', () => {
    expect(normalizeDisplayName('  王主管 ')).toBe('王主管')
  })
})
