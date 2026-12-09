import { Logger } from '@nestjs/common'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccountService } from '../../src/modules/auth/account.service'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import { closedPort, countMail, extractToken, guestAgent, NEW_PASSWORD, uniqueEmail, waitForMail } from './support'

const SMTP_USER = 'smtp-user-a06'
const SMTP_PASSWORD = 'smtp-secret-a06-do-not-log'

describe('A06：SMTP 失敗有真實錯誤與重送；忘記密碼維持中性回覆並留安全紀錄', () => {
  let broken: TestApp
  let working: TestApp
  const logged: string[] = []

  beforeAll(async () => {
    const port = await closedPort()
    // SMTP 指向沒有服務的 port，並設定帳密以確認紀錄不會帶出憑證
    broken = await createTestApp({
      env: { SMTP_PORT: String(port), SMTP_USER, SMTP_PASSWORD },
    })
    working = await createTestApp()
  })

  afterAll(async () => {
    await broken.close()
    await working.close()
  })

  beforeEach(async () => {
    await resetDatabase(working.prisma)
    logged.length = 0
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map((arg) => (arg instanceof Error ? `${arg.message}\n${arg.stack ?? ''}` : String(arg))).join(' '))
      })
    }
    for (const level of ['log', 'warn', 'error', 'info'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '))
      })
    }
  })

  it('邀請：SMTP 失敗回 502 MAIL_DELIVERY_FAILED，帳號保留為邀請中並標示寄送失敗；修好後重送成功', async () => {
    const supervisor = await createAdminUser(working.prisma, { role: 'SUPERVISOR', displayName: '主管' })
    const { agent } = await loginAs(broken, supervisor)
    const email = uniqueEmail('a06-invite')

    const failed = await agent.post('/api/v1/admin/users').send({ email, displayName: '新同工' })
    expect(failed.status).toBe(502)
    expect(errorCode(failed.body)).toBe('MAIL_DELIVERY_FAILED')
    const message = readString(failed.body, 'error', 'message')
    expect(message).toContain('重新寄送')
    expect(JSON.stringify(failed.body)).not.toMatch(/ECONNREFUSED|smtp|127\.0\.0\.1/i)

    const user = await broken.prisma.adminUser.findUniqueOrThrow({ where: { emailNormalized: email } })
    expect(user.status).toBe('INVITED')
    const list = await agent.get('/api/v1/admin/users').query({ q: email }).expect(200)
    expect(readPath(list.body, 'data', '0', 'invitation', 'deliveryStatus')).toBe('FAILED')
    expect(readPath(list.body, 'data', '0', 'invitation', 'deliveryAttemptedAt')).toEqual(expect.any(String))

    // 仍無法寄送時重送也回真實錯誤
    const retryFailed = await agent.post(`/api/v1/admin/users/${user.id}/resend-invite`)
    expect(retryFailed.status).toBe(502)
    expect(errorCode(retryFailed.body)).toBe('MAIL_DELIVERY_FAILED')
    expect(await countMail(email)).toBe(0)

    // 修好 SMTP（以正確設定啟動的 API）後重送成功，舊連結全部失效
    const { agent: fixedAgent } = await loginAs(working, supervisor)
    const resent = await fixedAgent.post(`/api/v1/admin/users/${user.id}/resend-invite`).expect(200)
    expect(readPath(resent.body, 'data', 'invitation', 'deliveryStatus')).toBe('SENT')
    const token = extractToken(await waitForMail(email), working.config.http.appOrigin, '/admin/accept-invite')
    expect(await working.prisma.authToken.count({ where: { userId: user.id, revokedAt: { not: null } } })).toBe(2)
    await (await guestAgent(working)).post('/api/v1/auth/accept-invite').send({ token, newPassword: NEW_PASSWORD }).expect(204)
    await loginAs(working, { email, password: NEW_PASSWORD })

    const actions = (await working.prisma.auditLog.findMany({ where: { resourceId: user.id } })).map((log) => log.action)
    expect(actions.filter((action) => action === 'admin_user.invite_mail_failed')).toHaveLength(2)
    expect(actions).toContain('admin_user.invite_mail_sent')

    const logText = logged.join('\n')
    expect(logText).toContain('寄信失敗')
    expect(logText).not.toContain(SMTP_PASSWORD)
    expect(logText).not.toContain(SMTP_USER)
    expect(logText).not.toContain(token)
    expect(logText).not.toContain('#token=')
    expect(logText).not.toContain(email)
  })

  it('忘記密碼：SMTP 失敗仍回與不存在帳號相同的中性訊息，紀錄不含 email、連結、token 或 SMTP 憑證；修好後可再申請', async () => {
    const user = await createAdminUser(working.prisma, { email: uniqueEmail('a06-reset') })

    const existing = await (await guestAgent(broken)).post('/api/v1/auth/forgot-password').send({ email: user.email })
    const missing = await (await guestAgent(broken)).post('/api/v1/auth/forgot-password').send({ email: uniqueEmail('a06-none') })
    expect(existing.status).toBe(202)
    expect(missing.status).toBe(202)
    expect(existing.body).toEqual(missing.body)
    await broken.app.get(AccountService).whenIdle()

    const failedToken = await working.prisma.authToken.findFirstOrThrow({ where: { userId: user.id } })
    expect(failedToken.deliveryStatus).toBe('FAILED')
    const audit = await working.prisma.auditLog.findFirstOrThrow({
      where: { resourceId: user.id, action: 'auth.password_reset_mail_failed' },
    })
    expect(JSON.stringify(audit.changes)).not.toMatch(/token|smtp-secret/i)

    const logText = logged.join('\n')
    expect(logText).toContain('重設密碼信寄送失敗')
    expect(logText).not.toContain(SMTP_PASSWORD)
    expect(logText).not.toContain(SMTP_USER)
    expect(logText).not.toContain(user.email)
    expect(logText).not.toContain('#token=')
    expect(logText).not.toContain('/admin/reset-password')

    // 修好後再次申請：舊的失敗連結被撤銷，新連結可用
    await (await guestAgent(working)).post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(202)
    await working.app.get(AccountService).whenIdle()
    const token = extractToken(await waitForMail(user.email), working.config.http.appOrigin, '/admin/reset-password')
    expect(logged.join('\n')).not.toContain(token)
    await (await guestAgent(working)).post('/api/v1/auth/reset-password').send({ token, newPassword: NEW_PASSWORD }).expect(204)
    await loginAs(working, { email: user.email, password: NEW_PASSWORD })
  })
})
