import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AccountService } from '../../src/modules/auth/account.service'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import { extractToken, guestAgent, NEW_PASSWORD, uniqueEmail, waitForMail } from './support'

const ACCEPT_PATH = '/admin/accept-invite'
const RESET_PATH = '/admin/reset-password'

describe('A03：邀請／重設 token 到期、重用、撤銷均失敗；新 token 可完成流程', () => {
  let testApp: TestApp

  beforeAll(async () => {
    testApp = await createTestApp()
  })

  afterAll(async () => {
    await testApp.close()
  })

  beforeEach(async () => {
    await resetDatabase(testApp.prisma)
  })

  async function inviteUser(email: string) {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(testApp, supervisor)
    const response = await agent.post('/api/v1/admin/users').send({ email, displayName: '受邀者' }).expect(201)
    const token = extractToken(await waitForMail(email), testApp.config.http.appOrigin, ACCEPT_PATH)
    return { agent, userId: readString(response.body, 'data', 'id'), token }
  }

  async function accept(token: string, newPassword = NEW_PASSWORD) {
    return (await guestAgent(testApp)).post('/api/v1/auth/accept-invite').send({ token, newPassword })
  }

  async function requestReset(email: string, expectedMailCount: number): Promise<string> {
    const response = await (await guestAgent(testApp)).post('/api/v1/auth/forgot-password').send({ email }).expect(202)
    expect(readPath(response.body, 'data', 'message')).toEqual(expect.any(String))
    await testApp.app.get(AccountService).whenIdle()
    return extractToken(await waitForMail(email, expectedMailCount), testApp.config.http.appOrigin, RESET_PATH)
  }

  async function reset(token: string, newPassword = NEW_PASSWORD) {
    return (await guestAgent(testApp)).post('/api/v1/auth/reset-password').send({ token, newPassword })
  }

  function expectTokenInvalid(response: { status: number; body: unknown }) {
    expect(response.status).toBe(400)
    expect(errorCode(response.body)).toBe('TOKEN_INVALID')
  }

  it('邀請：過期的連結失敗；重送後舊連結失效、新連結可用；用過後不能再用', async () => {
    const email = uniqueEmail('a03-invite')
    const { agent, userId, token: first } = await inviteUser(email)

    // 過期
    await testApp.prisma.authToken.updateMany({ where: { userId }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expectTokenInvalid(await accept(first))
    const listed = await agent.get(`/api/v1/admin/users/${userId}`).expect(200)
    expect(readPath(listed.body, 'data', 'invitation', 'expired')).toBe(true)

    // 重送：發新連結，舊的撤銷
    await agent.post(`/api/v1/admin/users/${userId}/resend-invite`).expect(200)
    const second = extractToken(await waitForMail(email, 2), testApp.config.http.appOrigin, ACCEPT_PATH)
    expect(second).not.toBe(first)
    await agent.post(`/api/v1/admin/users/${userId}/resend-invite`).expect(200)
    const third = extractToken(await waitForMail(email, 3), testApp.config.http.appOrigin, ACCEPT_PATH)
    expectTokenInvalid(await accept(second))
    expect(await testApp.prisma.authToken.count({ where: { userId, revokedAt: { not: null } } })).toBe(2)

    // 密碼不符規則時不消耗連結
    const weak = await accept(third, 'short')
    expect(weak.status).toBe(400)
    expect(errorCode(weak.body)).toBe('VALIDATION_ERROR')
    expect(readPath(weak.body, 'error', 'fieldErrors', 'newPassword')).toBeDefined()
    const sameAsEmail = await accept(third, email)
    expect(sameAsEmail.status).toBe(400)

    await accept(third).then((response) => expect(response.status).toBe(204))
    // 重用
    expectTokenInvalid(await accept(third, 'another strong passphrase'))
    // 已啟用的帳號不能再重送邀請
    const resend = await agent.post(`/api/v1/admin/users/${userId}/resend-invite`)
    expect(resend.status).toBe(409)
    expect(errorCode(resend.body)).toBe('INVALID_TRANSITION')

    await loginAs(testApp, { email, password: NEW_PASSWORD })
  })

  it('邀請：停用後連結失效；同一連結同時送出只有一個成功', async () => {
    const emailA = uniqueEmail('a03-disabled')
    const invitedA = await inviteUser(emailA)
    await invitedA.agent.patch(`/api/v1/admin/users/${invitedA.userId}`).send({ status: 'DISABLED' }).expect(200)
    expectTokenInvalid(await accept(invitedA.token))

    // 重新啟用尚未設定密碼的帳號 → 回到邀請中，需重送
    const enabled = await invitedA.agent.patch(`/api/v1/admin/users/${invitedA.userId}`).send({ status: 'ACTIVE' }).expect(200)
    expect(readPath(enabled.body, 'data', 'status')).toBe('INVITED')
    expect(readPath(enabled.body, 'data', 'invitation')).toBeNull()

    const emailB = uniqueEmail('a03-race')
    const { token } = await inviteUser(emailB)
    const [first, second] = await Promise.all([accept(token), accept(token, 'another strong passphrase')])
    expect([first.status, second.status].sort()).toEqual([204, 400])
  })

  it('重設密碼：亂碼、過期、重用與被新申請撤銷的連結失敗；新連結成功', async () => {
    const user = await createAdminUser(testApp.prisma, { email: uniqueEmail('a03-reset') })

    expectTokenInvalid(await reset('not-a-real-token-but-long-enough-to-look-real-123'))

    const first = await requestReset(user.email, 1)
    const second = await requestReset(user.email, 2)
    expect(second).not.toBe(first)
    // 第二次申請撤銷第一張
    expectTokenInvalid(await reset(first))

    // 過期
    await testApp.prisma.authToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })
    expectTokenInvalid(await reset(second))

    // 30 分鐘期限
    const third = await requestReset(user.email, 3)
    const record = await testApp.prisma.authToken.findFirstOrThrow({
      where: { userId: user.id, revokedAt: null, usedAt: null },
    })
    const ttl = record.expiresAt.getTime() - record.createdAt.getTime()
    expect(ttl).toBe(30 * 60 * 1000)
    expect(record.deliveryStatus).toBe('SENT')

    const ok = await reset(third)
    expect(ok.status).toBe(204)
    expectTokenInvalid(await reset(third, 'yet another strong passphrase'))

    // 新密碼可登入，舊密碼不行
    await loginAs(testApp, { email: user.email, password: NEW_PASSWORD })
    const old = await (await guestAgent(testApp)).post('/api/v1/auth/login').send({ email: user.email, password: user.password })
    expect(old.status).toBe(401)

    const actions = (await testApp.prisma.auditLog.findMany({ where: { resourceId: user.id } })).map((log) => log.action)
    expect(actions).toEqual(expect.arrayContaining(['auth.password_reset_requested', 'auth.password_reset']))
  })

  it('邀請 token 不能拿來重設密碼，重設 token 也不能接受邀請', async () => {
    const email = uniqueEmail('a03-cross')
    const { token: inviteToken } = await inviteUser(email)
    expectTokenInvalid(await reset(inviteToken))

    const active = await createAdminUser(testApp.prisma, { email: uniqueEmail('a03-cross-active') })
    const resetToken = await requestReset(active.email, 1)
    expectTokenInvalid(await accept(resetToken))
    // 原本的邀請仍可使用
    expect((await accept(inviteToken)).status).toBe(204)
  })

  it('忘記密碼：不存在、邀請中、停用的帳號回相同訊息且不寄信', async () => {
    const invited = await createAdminUser(testApp.prisma, { email: uniqueEmail('a03-f-inv'), status: 'INVITED', password: null })
    const disabled = await createAdminUser(testApp.prisma, { email: uniqueEmail('a03-f-dis'), status: 'DISABLED' })
    const active = await createAdminUser(testApp.prisma, { email: uniqueEmail('a03-f-act') })
    const bodies: unknown[] = []
    for (const email of [uniqueEmail('a03-f-none'), invited.email, disabled.email, active.email]) {
      const response = await (await guestAgent(testApp)).post('/api/v1/auth/forgot-password').send({ email }).expect(202)
      bodies.push(response.body)
    }
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1)
    await testApp.app.get(AccountService).whenIdle()
    expect(await testApp.prisma.authToken.count({ where: { userId: { in: [invited.id, disabled.id] } } })).toBe(0)
    expect(await testApp.prisma.authToken.count({ where: { userId: active.id } })).toBe(1)
  })
})
