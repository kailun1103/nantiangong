import { describe, expect, it } from 'vitest'
import { describeMailError } from './mail.service'
import { buildTokenLink, escapeHtml, renderInviteMail, renderPasswordResetMail } from './mail-templates'

describe('帳號信件範本', () => {
  it('連結把 token 放在 fragment，不放在查詢字串', () => {
    const link = buildTokenLink('http://localhost:5173', '/admin/accept-invite', 'abc_DEF-123')
    expect(link).toBe('http://localhost:5173/admin/accept-invite#token=abc_DEF-123')
    expect(new URL(link).search).toBe('')
  })

  it('邀請信：繁體中文、含角色、期限與連結；HTML 會跳脫名稱', () => {
    const mail = renderInviteMail({
      displayName: '<b>新同工</b>',
      inviterName: '王小明',
      role: 'SUPERVISOR',
      link: 'http://localhost:5173/admin/accept-invite#token=t',
      expiresInHours: 24,
    })
    expect(mail.subject).toContain('邀請')
    expect(mail.text).toContain('帳號角色為「管理員」')
    expect(mail.text).toContain('請聯絡邀請您的管理員重新寄送邀請')
    expect(mail.text).not.toContain('主管')
    expect(mail.text).toContain('24 小時')
    expect(mail.text).toContain('http://localhost:5173/admin/accept-invite#token=t')
    expect(mail.html).toContain('&lt;b&gt;新同工&lt;/b&gt;')
    expect(mail.html).not.toContain('<b>新同工</b>')
  })

  it('舊的一般管理員（ADMIN）照實標示不能發布', () => {
    const mail = renderInviteMail({ displayName: '同工', inviterName: '王小明', role: 'ADMIN', link: 'http://x.test/#token=t', expiresInHours: 24 })
    expect(mail.text).toContain('「一般管理員（不能發布）」')
  })

  it('重設信：30 分鐘、單次使用說明', () => {
    const mail = renderPasswordResetMail({ displayName: '同工', link: 'http://x.test/admin/reset-password#token=t', expiresInMinutes: 30 })
    expect(mail.subject).toContain('重設密碼')
    expect(mail.text).toContain('30 分鐘')
    expect(mail.text).toContain('只能使用一次')
  })

  it('escapeHtml 處理五個特殊字元', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;')
  })
})

describe('describeMailError', () => {
  it('只輸出錯誤代碼與 SMTP 回應碼，不帶原始訊息', () => {
    const error = Object.assign(new Error('Invalid login: 535 user secret-user password hunter2'), { code: 'EAUTH', responseCode: 535 })
    expect(describeMailError(error)).toBe('EAUTH/smtp-535')
    expect(describeMailError(new Error('connect ECONNREFUSED'))).toBe('unknown')
    expect(describeMailError(Object.assign(new Error('x'), { code: 'not a code; drop table' }))).toBe('unknown')
    expect(describeMailError('string')).toBe('unknown')
  })
})
