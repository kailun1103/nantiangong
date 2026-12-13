import * as argon2 from 'argon2'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runInTransaction } from '../../src/database/transactions'
import { AdminBootstrapService } from '../../src/modules/admin-users/admin-bootstrap.service'
import { AccountTokensService } from '../../src/modules/auth/account-tokens.service'
import { ARGON2_OPTIONS } from '../../src/modules/auth/password.service'
import {
  createAdminUser,
  createTestApp,
  DEFAULT_TEST_PASSWORD,
  errorCode,
  loginAs,
  readPath,
  readString,
  resetDatabase,
  type TestApp,
} from '../helpers'
import { guestAgent, NEW_PASSWORD, uniqueEmail } from './support'

// 帳號與權限的邊界情況：覆蓋率報告列出、既有測試沒有走到的分支。
// 包含密碼雜湊升級、逾時 session 取 CSRF、帳號狀態轉換限制、沒有變更時不撤銷登入、
// 同時邀請同一 email、同一重設連結同時送出、第一位主管 bootstrap 的檢查、顯示名稱在各入口的字數規則

// 顯示名稱字數（上限 50）：先 NFC 正規化，emoji、❤️ 算 1 字；e + U+0301 正規化後合併成 é（1 字）
const NAME_50 = `❤️${'😀'.repeat(48)}é`
const NAME_50_STORED = `❤️${'😀'.repeat(48)}é`
const NAME_51 = `❤️${'😀'.repeat(49)}é`

describe('A07：帳號與權限的邊界情況', () => {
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

  it('登入時若密碼雜湊參數較舊，會以目前參數重新雜湊；新舊雜湊都能用原密碼登入', async () => {
    const user = await createAdminUser(testApp.prisma)
    const weakHash = await argon2.hash(DEFAULT_TEST_PASSWORD, { ...ARGON2_OPTIONS, timeCost: 1 })
    expect(argon2.needsRehash(weakHash, ARGON2_OPTIONS)).toBe(true)
    await testApp.prisma.adminUser.update({ where: { id: user.id }, data: { passwordHash: weakHash } })

    await loginAs(testApp, user)
    const upgraded = await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: user.id } })
    expect(upgraded.passwordHash).not.toBe(weakHash)
    expect(upgraded.passwordHash).toMatch(/^\$argon2id\$/)
    expect(argon2.needsRehash(upgraded.passwordHash ?? '', ARGON2_OPTIONS)).toBe(false)
    // 升級不影響登入狀態版本（不會讓其他裝置被登出）
    expect(upgraded.authVersion).toBe(user.authVersion)

    // 已是目前參數時不再改寫
    await loginAs(testApp, user)
    const again = await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: user.id } })
    expect(again.passwordHash).toBe(upgraded.passwordHash)
  })

  it('已超過絕對期限的 session 取 CSRF token：回 403 CSRF_INVALID（不是 500），重新整理後可取得新的 token', async () => {
    const user = await createAdminUser(testApp.prisma)
    const { agent } = await loginAs(testApp, user)
    await testApp.prisma.$executeRaw`
      UPDATE "admin_sessions"
      SET "sess" = jsonb_set("sess"::jsonb, '{absoluteExpiresAt}', to_jsonb(${Date.now() - 1000}::bigint))::json
    `
    const expired = await agent.get('/api/v1/auth/csrf')
    expect(expired.status).toBe(403)
    expect(errorCode(expired.body)).toBe('CSRF_INVALID')
    expect(readString(expired.body, 'error', 'message')).toBe('登入已逾時，請重新整理頁面後再試')
    expect(await testApp.prisma.adminSession.count()).toBe(0)

    const fresh = await agent.get('/api/v1/auth/csrf').expect(200)
    expect(readString(fresh.body, 'data', 'token')).not.toBe('')
    await agent.get('/api/v1/auth/me').expect(401)
  })

  it('邀請中的帳號不能由主管直接改為啟用；未帶任何欄位回欄位錯誤', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const invited = await createAdminUser(testApp.prisma, { status: 'INVITED', password: null })
    const { agent } = await loginAs(testApp, supervisor)

    const activate = await agent.patch(`/api/v1/admin/users/${invited.id}`).send({ status: 'ACTIVE' })
    expect(activate.status).toBe(409)
    expect(errorCode(activate.body)).toBe('INVALID_TRANSITION')
    expect(readString(activate.body, 'error', 'message')).toContain('邀請連結設定密碼')
    expect(await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: invited.id } })).toMatchObject({ status: 'INVITED' })

    const empty = await agent.patch(`/api/v1/admin/users/${invited.id}`).send({})
    expect(errorCode(empty.body)).toBe('VALIDATION_ERROR')
    expect(readString(empty.body, 'error', 'message')).toBe('請至少修改一個欄位')
  })

  it('主管送出與目前相同的角色、狀態與名稱：不寫紀錄，也不撤銷對方的登入', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const target = await createAdminUser(testApp.prisma, { role: 'ADMIN', displayName: '王小明' })
    const { agent } = await loginAs(testApp, supervisor)
    const targetSession = await loginAs(testApp, target)

    const response = await agent
      .patch(`/api/v1/admin/users/${target.id}`)
      .send({ role: 'ADMIN', status: 'ACTIVE', displayName: '  王小明 ' })
      .expect(200)
    expect(readPath(response.body, 'data')).toMatchObject({ role: 'ADMIN', status: 'ACTIVE', displayName: '王小明' })
    expect(await testApp.prisma.auditLog.count({ where: { resourceId: target.id, action: { startsWith: 'admin_user.' } } })).toBe(0)
    expect(await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: target.id } })).toMatchObject({ authVersion: target.authVersion })
    await targetSession.agent.get('/api/v1/auth/me').expect(200)
  })

  it('邀請已有帳號的 email：依帳號狀態提示下一步（停用可重新啟用、啟用中無提示）', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const disabled = await createAdminUser(testApp.prisma, { email: uniqueEmail('a07-disabled'), status: 'DISABLED' })
    const active = await createAdminUser(testApp.prisma, { email: uniqueEmail('a07-active') })
    const { agent } = await loginAs(testApp, supervisor)

    const disabledResponse = await agent.post('/api/v1/admin/users').send({ email: disabled.email.toUpperCase(), displayName: '新人' })
    expect(disabledResponse.status).toBe(409)
    expect(readPath(disabledResponse.body, 'error', 'fieldErrors', 'email')).toEqual(['此電子郵件已有帳號（已停用，可重新啟用）'])

    const activeResponse = await agent.post('/api/v1/admin/users').send({ email: active.email, displayName: '新人' })
    expect(activeResponse.status).toBe(409)
    expect(readPath(activeResponse.body, 'error', 'fieldErrors', 'email')).toEqual(['此電子郵件已有帳號'])
    expect(await testApp.prisma.adminUser.count()).toBe(3)
  })

  it('兩位主管同時邀請同一個 email：只建立一個帳號，另一位收到 409', async () => {
    const first = await loginAs(testApp, await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' }))
    const second = await loginAs(testApp, await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' }))
    const email = uniqueEmail('a07-race')

    const responses = await Promise.all(
      [first, second].map((actor) => actor.agent.post('/api/v1/admin/users').send({ email, displayName: '受邀者' })),
    )
    const statuses = responses.map((response) => response.status).sort()
    expect(statuses, JSON.stringify(responses.map((response) => response.body))).toEqual([201, 409])
    const conflict = responses.find((response) => response.status === 409)
    expect(errorCode(conflict?.body)).toBe('CONFLICT')
    expect(await testApp.prisma.adminUser.count({ where: { emailNormalized: email } })).toBe(1)
    expect(await testApp.prisma.authToken.count({ where: { purpose: 'INVITE', usedAt: null, revokedAt: null } })).toBe(1)
  })

  it('同一個重設密碼連結同時送出兩次：只有一次成功，另一次回 TOKEN_INVALID', async () => {
    const user = await createAdminUser(testApp.prisma)
    const tokens = testApp.app.get(AccountTokensService)
    const issued = await runInTransaction(testApp.prisma, (tx) =>
      tokens.issue(tx, { userId: user.id, purpose: 'PASSWORD_RESET', createdById: null }),
    )

    const [a, b] = await Promise.all([guestAgent(testApp), guestAgent(testApp)])
    const responses = await Promise.all([
      a.post('/api/v1/auth/reset-password').send({ token: issued.token, newPassword: NEW_PASSWORD }),
      b.post('/api/v1/auth/reset-password').send({ token: issued.token, newPassword: 'another strong passphrase' }),
    ])
    const statuses = responses.map((response) => response.status).sort()
    expect(statuses, JSON.stringify(responses.map((response) => response.body))).toEqual([204, 400])
    expect(errorCode(responses.find((response) => response.status === 400)?.body)).toBe('TOKEN_INVALID')
    expect(await testApp.prisma.auditLog.count({ where: { resourceId: user.id, action: 'auth.password_reset' } })).toBe(1)

    // 成功的那一次設定的密碼可以登入
    const winner = responses[0]?.status === 204 ? NEW_PASSWORD : 'another strong passphrase'
    await loginAs(testApp, { email: user.email, password: winner })
  })

  it('本人把顯示名稱改成相同的值：回傳目前資料，不寫紀錄', async () => {
    const user = await createAdminUser(testApp.prisma, { displayName: '王小明' })
    const { agent } = await loginAs(testApp, user)
    const response = await agent.patch('/api/v1/auth/me').send({ displayName: ' 王小明 ' }).expect(200)
    expect(readPath(response.body, 'data', 'displayName')).toBe('王小明')
    expect(await testApp.prisma.auditLog.count({ where: { action: 'admin_user.profile_updated' } })).toBe(0)
  })

  it('顯示名稱字數：正規化後 50 字在邀請、主管編輯、本人修改都可以並存成 NFC；51 字都回欄位錯誤', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const target = await createAdminUser(testApp.prisma, { displayName: '王小明' })
    const { agent } = await loginAs(testApp, supervisor)
    const storedName = async (id: string) => (await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id } })).displayName

    // 邀請
    const invited = await agent.post('/api/v1/admin/users').send({ email: uniqueEmail('name-50'), displayName: NAME_50 }).expect(201)
    expect(readString(invited.body, 'data', 'displayName')).toBe(NAME_50_STORED)
    expect(await storedName(readString(invited.body, 'data', 'id'))).toBe(NAME_50_STORED)
    const inviteOver = await agent.post('/api/v1/admin/users').send({ email: uniqueEmail('name-51'), displayName: NAME_51 }).expect(400)
    expect(readPath(inviteOver.body, 'error', 'fieldErrors')).toEqual({ displayName: ['顯示名稱請在 50 字以內'] })

    // 主管編輯
    const editOver = await agent.patch(`/api/v1/admin/users/${target.id}`).send({ displayName: NAME_51 }).expect(400)
    expect(readPath(editOver.body, 'error', 'fieldErrors')).toEqual({ displayName: ['顯示名稱請在 50 字以內'] })
    expect(await storedName(target.id)).toBe('王小明')
    const edited = await agent.patch(`/api/v1/admin/users/${target.id}`).send({ displayName: NAME_50 }).expect(200)
    expect(readString(edited.body, 'data', 'displayName')).toBe(NAME_50_STORED)
    expect(await storedName(target.id)).toBe(NAME_50_STORED)

    // 本人修改（主管改自己的名稱）
    const profileOver = await agent.patch('/api/v1/auth/me').send({ displayName: NAME_51 }).expect(400)
    expect(readPath(profileOver.body, 'error', 'fieldErrors')).toEqual({ displayName: ['顯示名稱請在 50 字以內'] })
    expect(await storedName(supervisor.id)).toBe(supervisor.displayName)
    const profile = await agent.patch('/api/v1/auth/me').send({ displayName: NAME_50 }).expect(200)
    expect(readString(profile.body, 'data', 'displayName')).toBe(NAME_50_STORED)
    expect(await storedName(supervisor.id)).toBe(NAME_50_STORED)
  })

  it('帳號列表可依 email 與最後更新時間排序', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR', email: 'm-supervisor@example.test' })
    const zed = await createAdminUser(testApp.prisma, { email: 'z-admin@example.test' })
    const amy = await createAdminUser(testApp.prisma, { email: 'a-admin@example.test' })
    const { agent } = await loginAs(testApp, supervisor)

    // 指定 sort 未指定 order 時預設由小到大
    const byEmail = await agent.get('/api/v1/admin/users').query({ sort: 'email' }).expect(200)
    expect(readPath(byEmail.body, 'meta', 'total')).toBe(3)
    expect(['0', '1', '2'].map((index) => readString(byEmail.body, 'data', index, 'email'))).toEqual([
      amy.email,
      supervisor.email,
      zed.email,
    ])

    await testApp.prisma.adminUser.update({ where: { id: amy.id }, data: { displayName: '最近修改' } })
    const byUpdated = await agent.get('/api/v1/admin/users').query({ sort: 'updatedAt', order: 'desc' }).expect(200)
    expect(readString(byUpdated.body, 'data', '0', 'id')).toBe(amy.id)
  })
})

describe('A07：第一位主管 bootstrap 的檢查（服務層）', () => {
  let testApp: TestApp
  let bootstrap: AdminBootstrapService
  const PASSWORD = 'bootstrap passphrase 2026'

  beforeAll(async () => {
    testApp = await createTestApp()
    bootstrap = testApp.app.get(AdminBootstrapService)
  })

  afterAll(async () => {
    await testApp.close()
  })

  beforeEach(async () => {
    await resetDatabase(testApp.prisma)
  })

  it('輸入檢查一次列出所有問題：email 格式、顯示名稱長度、密碼規則（含不可與 email 相同）', () => {
    expect(bootstrap.validate({ email: 'not-an-email', displayName: '   ', password: 'short' })).toEqual({
      email: '電子郵件格式不正確',
      displayName: '顯示名稱需為 1–50 字',
      password: '密碼長度需為 10–256 個字元',
    })
    expect(bootstrap.validate({ email: 'boss@example.test', displayName: '主'.repeat(51), password: 'BOSS@example.test' })).toEqual({
      displayName: '顯示名稱需為 1–50 字',
      password: '密碼不可與電子郵件相同',
    })
    expect(bootstrap.validate({ email: ' boss@example.test ', displayName: '主管', password: PASSWORD })).toEqual({})
  })

  it('顯示名稱字數與邀請、編輯、本人修改相同：正規化後 51 字被擋，50 字可以並存成 NFC', async () => {
    await expect(bootstrap.bootstrap({ email: 'boss@example.test', displayName: NAME_51, password: PASSWORD })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: { displayName: ['顯示名稱需為 1–50 字'] },
    })
    expect(await testApp.prisma.adminUser.count()).toBe(0)

    const created = await bootstrap.bootstrap({ email: 'boss@example.test', displayName: NAME_50, password: PASSWORD })
    expect(created.displayName).toBe(NAME_50_STORED)
    expect(await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({ displayName: NAME_50_STORED })
  })

  it('輸入不合格時不建立帳號', async () => {
    await expect(bootstrap.bootstrap({ email: 'bad', displayName: '主管', password: PASSWORD })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: { email: ['電子郵件格式不正確'] },
    })
    expect(await testApp.prisma.adminUser.count()).toBe(0)
  })

  it('email 已被一般管理員使用時拒絕，不把既有帳號升級為主管', async () => {
    const existing = await createAdminUser(testApp.prisma, { email: 'boss@example.test', role: 'ADMIN' })
    expect(await bootstrap.hasActiveSupervisor()).toBe(false)
    await expect(bootstrap.bootstrap({ email: 'BOSS@example.test', displayName: '主管', password: PASSWORD })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: '此電子郵件已有帳號，請改用其他電子郵件',
    })
    expect(await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: existing.id } })).toMatchObject({ role: 'ADMIN' })
  })

  it('兩個 bootstrap 同時執行：只建立一位主管，另一個因已有主管被拒', async () => {
    const results = await Promise.allSettled([
      bootstrap.bootstrap({ email: 'first@example.test', displayName: '甲', password: PASSWORD }),
      bootstrap.bootstrap({ email: 'second@example.test', displayName: '乙', password: PASSWORD }),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((result) => result.status === 'rejected')
    expect(rejected?.status === 'rejected' ? rejected.reason : undefined).toMatchObject({ code: 'CONFLICT' })
    expect(await testApp.prisma.adminUser.count({ where: { role: 'SUPERVISOR', status: 'ACTIVE' } })).toBe(1)
    expect(await bootstrap.hasActiveSupervisor()).toBe(true)
    expect(await testApp.prisma.auditLog.count({ where: { action: 'admin_user.bootstrapped' } })).toBe(1)
  })
})
