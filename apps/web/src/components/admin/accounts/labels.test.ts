import { describe, expect, it } from 'vitest'
import { parseFragmentToken } from '../../../hooks/admin/accounts/useFragmentToken'
import type { AdminUser } from '../../../hooks/admin/accounts/api'
import { ROLE_LABELS } from '../../../lib/auth'
import { displayNameLength, invitationSummary, isLegacyAdmin, looksLikeEmail, ROLE_DESCRIPTIONS, validateNewPassword } from './labels'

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
    expect(validateNewPassword('short', 'short').newPassword).toContain('10')
    expect(validateNewPassword('a long enough passphrase', 'different').confirmPassword).toBe('兩次輸入的密碼不一致')
    expect(validateNewPassword('a long enough passphrase', 'a long enough passphrase')).toEqual({})
  })

  it('新密碼長度的算法與後端相同：下限以字數計（emoji 算 1 字），上限以 String#length 計', () => {
    // 後端 DTO 的 MinLength 以字數計：5 個 emoji 只有 5 字，不到 10 字
    const fiveEmoji = '😀'.repeat(5)
    expect(fiveEmoji.length).toBe(10)
    expect(validateNewPassword(fiveEmoji, fiveEmoji).newPassword).toContain('10')
    const tenEmoji = '😀'.repeat(10)
    expect(validateNewPassword(tenEmoji, tenEmoji)).toEqual({})
    // 後端 checkNewPassword 的上限以 String#length 計：128 個 emoji（長度 256）可以，129 個（長度 258）不行
    const maxEmoji = '😀'.repeat(128)
    expect(validateNewPassword(maxEmoji, maxEmoji)).toEqual({})
    const overEmoji = '😀'.repeat(129)
    expect(validateNewPassword(overEmoji, overEmoji).newPassword).toContain('256')
  })

  it('顯示名稱字數與 API 相同：NFC 正規化並去除前後空白後計算，emoji、❤️ 算 1 字', () => {
    expect(displayNameLength('  王小明 ')).toBe(3)
    expect(displayNameLength('😀'.repeat(50))).toBe(50)
    expect(displayNameLength('❤\uFE0F'.repeat(50))).toBe(50)
    // e + U+0301 正規化後合併成「é」，算 1 字
    expect(displayNameLength('e\u0301')).toBe(1)
    expect(displayNameLength(`❤\uFE0F${'😀'.repeat(48)}e\u0301`)).toBe(50)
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

  it('只有一種身分「管理員」；舊的一般管理員照實標示為不能發布', () => {
    expect(ROLE_LABELS.SUPERVISOR).toBe('管理員')
    expect(ROLE_LABELS.ADMIN).toBe('一般管理員（不能發布）')
    expect(isLegacyAdmin(user({ role: 'ADMIN' }))).toBe(true)
    expect(isLegacyAdmin(user({ role: 'SUPERVISOR' }))).toBe(false)
    expect(ROLE_DESCRIPTIONS.ADMIN).toContain('不能發布')
    for (const text of [...Object.values(ROLE_LABELS), ...Object.values(ROLE_DESCRIPTIONS)]) {
      expect(text).not.toMatch(/主管|送審/)
    }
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
