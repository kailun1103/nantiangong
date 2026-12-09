import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AccountService } from '../../src/modules/auth/account.service'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'
import { extractToken, guestAgent, NEW_PASSWORD, uniqueEmail, waitForMail } from './support'

describe('A04：停用、角色變更、重設／變更密碼、撤銷登入後舊 Cookie 立即 401', () => {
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

  async function setup() {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR', displayName: '主管' })
    const target = await createAdminUser(testApp.prisma, { email: uniqueEmail('a04'), displayName: '同工' })
    const { agent: supervisorAgent } = await loginAs(testApp, supervisor)
    const { agent: targetAgent } = await loginAs(testApp, target)
    const { agent: targetOtherDevice } = await loginAs(testApp, target)
    await targetAgent.get('/api/v1/auth/me').expect(200)
    return { supervisor, target, supervisorAgent, targetAgent, targetOtherDevice }
  }

  async function expectSessionInvalid(agent: Awaited<ReturnType<typeof setup>>['targetAgent']) {
    const response = await agent.get('/api/v1/auth/me')
    expect(response.status).toBe(401)
    expect(errorCode(response.body)).toBe('UNAUTHENTICATED')
  }

  it('停用：舊 Cookie 401、無法登入；重新啟用後可再登入', async () => {
    const { target, supervisorAgent, targetAgent, targetOtherDevice } = await setup()
    const before = await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: target.id } })

    const response = await supervisorAgent.patch(`/api/v1/admin/users/${target.id}`).send({ status: 'DISABLED' }).expect(200)
    expect(readPath(response.body, 'data', 'status')).toBe('DISABLED')

    await expectSessionInvalid(targetAgent)
    await expectSessionInvalid(targetOtherDevice)
    const after = await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: target.id } })
    expect(after.authVersion).toBe(before.authVersion + 1)
    await expect(loginAs(testApp, target)).rejects.toThrow(/401/)

    await supervisorAgent.patch(`/api/v1/admin/users/${target.id}`).send({ status: 'ACTIVE' }).expect(200)
    await loginAs(testApp, target)

    const actions = (await testApp.prisma.auditLog.findMany({ where: { resourceId: target.id } })).map((log) => log.action)
    expect(actions).toEqual(expect.arrayContaining(['admin_user.disabled', 'admin_user.enabled']))
  })

  it('角色變更：舊 Cookie 401，重新登入後是新角色；只改顯示名稱不撤銷', async () => {
    const { target, supervisorAgent, targetAgent } = await setup()

    await supervisorAgent.patch(`/api/v1/admin/users/${target.id}`).send({ displayName: '同工甲' }).expect(200)
    const stillValid = await targetAgent.get('/api/v1/auth/me').expect(200)
    expect(readPath(stillValid.body, 'data', 'displayName')).toBe('同工甲')

    await supervisorAgent.patch(`/api/v1/admin/users/${target.id}`).send({ role: 'SUPERVISOR' }).expect(200)
    await expectSessionInvalid(targetAgent)
    const { agent } = await loginAs(testApp, target)
    const me = await agent.get('/api/v1/auth/me').expect(200)
    expect(readPath(me.body, 'data', 'role')).toBe('SUPERVISOR')

    const audit = await testApp.prisma.auditLog.findFirstOrThrow({ where: { resourceId: target.id, action: 'admin_user.role_changed' } })
    expect(audit.changes).toEqual({ role: { from: 'ADMIN', to: 'SUPERVISOR' } })
  })

  it('以重設連結設定新密碼：所有舊 Cookie 401', async () => {
    const { target, targetAgent, targetOtherDevice } = await setup()
    await (await guestAgent(testApp)).post('/api/v1/auth/forgot-password').send({ email: target.email }).expect(202)
    await testApp.app.get(AccountService).whenIdle()
    const token = extractToken(await waitForMail(target.email), testApp.config.http.appOrigin, '/admin/reset-password')
    await (await guestAgent(testApp)).post('/api/v1/auth/reset-password').send({ token, newPassword: NEW_PASSWORD }).expect(204)

    await expectSessionInvalid(targetAgent)
    await expectSessionInvalid(targetOtherDevice)
    await loginAs(testApp, { email: target.email, password: NEW_PASSWORD })
  })

  it('本人變更密碼：目前密碼錯誤回 400（不是 401）；成功後所有裝置（含目前）都需重新登入', async () => {
    const { target, targetAgent, targetOtherDevice } = await setup()

    const wrong = await targetAgent.post('/api/v1/auth/change-password').send({ currentPassword: 'not my password', newPassword: NEW_PASSWORD })
    expect(wrong.status).toBe(400)
    expect(readPath(wrong.body, 'error', 'fieldErrors', 'currentPassword')).toBeDefined()
    await targetAgent.get('/api/v1/auth/me').expect(200)

    const same = await targetAgent
      .post('/api/v1/auth/change-password')
      .send({ currentPassword: target.password, newPassword: target.password })
    expect(same.status).toBe(400)
    expect(readPath(same.body, 'error', 'fieldErrors', 'newPassword')).toBeDefined()

    await targetAgent.post('/api/v1/auth/change-password').send({ currentPassword: target.password, newPassword: NEW_PASSWORD }).expect(204)
    await expectSessionInvalid(targetAgent)
    await expectSessionInvalid(targetOtherDevice)
    await expect(loginAs(testApp, target)).rejects.toThrow(/401/)
    await loginAs(testApp, { email: target.email, password: NEW_PASSWORD })

    const audit = JSON.stringify(await testApp.prisma.auditLog.findMany({ where: { resourceId: target.id } }))
    expect(audit).toContain('auth.password_changed')
    expect(audit).not.toContain(NEW_PASSWORD)
  })

  it('主管撤銷他人登入：舊 Cookie 401，可再登入', async () => {
    const { target, supervisorAgent, targetAgent, targetOtherDevice } = await setup()
    await supervisorAgent.post(`/api/v1/admin/users/${target.id}/revoke-sessions`).expect(204)
    await expectSessionInvalid(targetAgent)
    await expectSessionInvalid(targetOtherDevice)
    await supervisorAgent.get('/api/v1/auth/me').expect(200)
    await loginAs(testApp, target)
  })

  it('主管被降級後，舊 Cookie 不能再呼叫主管端點', async () => {
    const { target, supervisor, supervisorAgent } = await setup()
    await supervisorAgent.patch(`/api/v1/admin/users/${target.id}`).send({ role: 'SUPERVISOR' }).expect(200)
    const { agent: newSupervisor } = await loginAs(testApp, target)
    await newSupervisor.patch(`/api/v1/admin/users/${supervisor.id}`).send({ role: 'ADMIN' }).expect(200)

    const blocked = await supervisorAgent.get('/api/v1/admin/users')
    expect(blocked.status).toBe(401)
    const { agent: demoted } = await loginAs(testApp, supervisor)
    const forbidden = await demoted.get('/api/v1/admin/users')
    expect(forbidden.status).toBe(403)
  })
})
