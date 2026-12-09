import { describe, expect, it } from 'vitest'
import { parseFragmentToken } from '../../../hooks/admin/accounts/useFragmentToken'
import type { AdminUser } from '../../../hooks/admin/accounts/api'
import { invitationSummary, looksLikeEmail, validateNewPassword } from './labels'

function user(overrides: Partial<AdminUser>): AdminUser {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'a@b.test',
    displayName: '同工',
    role: 'ADMIN',
    status: 'INVITED',
    createdAt: '2026-12-08T00:00:00.000Z',
    updatedAt: '2026-12-08T00:00:00.000Z',
    invitation: null,
    ...overrides,
  }
}

describe('帳號表單規則', () => {
  it('新密碼：長度、確認一致', () => {
    expect(validateNewPassword('', '')).toEqual({ newPassword: '請輸入新密碼', confirmPassword: '請再次輸入新密碼' })
    expect(validateNewPassword('short', 'short').newPassword).toContain('12')
    expect(validateNewPassword('a long enough passphrase', 'different').confirmPassword).toBe('兩次輸入的密碼不一致')
    expect(validateNewPassword('a long enough passphrase', 'a long enough passphrase')).toEqual({})
  })

  it('email 格式', () => {
    expect(looksLikeEmail(' staff@example.com ')).toBe(true)
    expect(looksLikeEmail('staff@example')).toBe(false)
  })

  it('從 fragment 取出 token', () => {
    expect(parseFragmentToken('#token=abc_DEF-123')).toBe('abc_DEF-123')
    expect(parseFragmentToken('#foo=1&token=xyz')).toBe('xyz')
    expect(parseFragmentToken('')).toBeNull()
    expect(parseFragmentToken('#token=')).toBeNull()
  })

  it('邀請狀態摘要', () => {
    expect(invitationSummary(user({ status: 'ACTIVE' }))).toBeNull()
    expect(invitationSummary(user({ invitation: null }))?.label).toBe('需重新寄送邀請')
    const base = { createdAt: '2026-12-08T00:00:00.000Z', expiresAt: '2026-12-09T00:00:00.000Z', deliveryAttemptedAt: null }
    expect(invitationSummary(user({ invitation: { ...base, expired: false, deliveryStatus: 'FAILED' } }))?.label).toBe('寄送失敗')
    expect(invitationSummary(user({ invitation: { ...base, expired: true, deliveryStatus: 'SENT' } }))?.label).toBe('邀請已過期')
    expect(invitationSummary(user({ invitation: { ...base, expired: false, deliveryStatus: 'SENT' } }))?.label).toBe('已寄出')
  })
})
