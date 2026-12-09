import { describe, expect, it } from 'vitest'
import { sanitizeAuditChanges } from './audit-sanitizer'

describe('sanitizeAuditChanges', () => {
  it('剔除密碼、token、cookie、session 等敏感鍵（含巢狀與大小寫）', () => {
    const result = sanitizeAuditChanges({
      role: { from: 'ADMIN', to: 'SUPERVISOR' },
      password: 'secret',
      passwordHash: '$argon2id$...',
      csrfToken: 'abc',
      nested: { Cookie: 'ntg.sid=x', sessionId: 'sid', keep: 1, Authorization: 'Bearer x' },
      list: [{ resetToken: 't', name: 'ok' }],
    })
    expect(result).toEqual({
      role: { from: 'ADMIN', to: 'SUPERVISOR' },
      nested: { keep: 1 },
      list: [{ name: 'ok' }],
    })
  })

  it('Date、bigint 轉為字串，undefined 欄位省略，循環參照不會無限遞迴', () => {
    const circular: Record<string, unknown> = { name: 'a' }
    circular.self = circular
    expect(
      sanitizeAuditChanges({
        at: new Date('2026-12-08T00:00:00Z'),
        size: 10n,
        missing: undefined,
        circular,
      }),
    ).toEqual({ at: '2026-12-08T00:00:00.000Z', size: '10', circular: { name: 'a', self: '[Circular]' } })
  })

  it('沒有內容時回傳 undefined', () => {
    expect(sanitizeAuditChanges(undefined)).toBeUndefined()
    expect(sanitizeAuditChanges(null)).toBeUndefined()
  })
})
