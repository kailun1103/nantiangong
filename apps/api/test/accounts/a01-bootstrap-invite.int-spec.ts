import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { sha256Hex } from '../../src/common/security/tokens'
import { findRepoRoot } from '../../src/config/repo-root'
import {
  createAdminUser,
  createTestApp,
  errorCode,
  loginAs,
  readPath,
  readString,
  resetDatabase,
  type TestApp,
} from '../helpers'
import { extractToken, guestAgent, NEW_PASSWORD, uniqueEmail, waitForMail } from './support'

const API_DIR = join(findRepoRoot(), 'apps', 'api')
const BOOTSTRAP_PASSWORD = 'first supervisor passphrase'

// 以子程序執行 admin:bootstrap（與 npm run admin:bootstrap 相同入口），連到測試資料庫
function runBootstrap(args: string[], input: string) {
  const result = spawnSync(process.execPath, ['-r', '@swc-node/register', 'src/cli/admin-bootstrap.ts', ...args], {
    cwd: API_DIR,
    env: { ...process.env },
    input,
    encoding: 'utf8',
    timeout: 90_000,
  })
  if (result.error) throw result.error
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` }
}

describe('A01：bootstrap 無預設帳密；邀請 → Mailpit 收信 → 接受 → 登入', () => {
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

  it('admin:bootstrap：沒有輸入就不建立帳號；--password-stdin 建立主管後可登入；已有主管時拒絕', { timeout: 240_000 }, async () => {
    const email = uniqueEmail('boot')

    // 非互動終端又沒有 --password-stdin：失敗且不建立任何帳號（沒有預設密碼可用）
    const noInput = runBootstrap(['--email', email, '--display-name', '主管'], '')
    expect(noInput.status).not.toBe(0)
    expect(await testApp.prisma.adminUser.count()).toBe(0)

    // 不接受以參數傳入密碼
    const passwordArg = runBootstrap(['--email', email, '--display-name', '主管', '--password', BOOTSTRAP_PASSWORD], '')
    expect(passwordArg.status).not.toBe(0)
    expect(passwordArg.output).not.toContain(BOOTSTRAP_PASSWORD)
    expect(await testApp.prisma.adminUser.count()).toBe(0)

    // 空密碼：拒絕
    const emptyPassword = runBootstrap(['--email', email, '--display-name', '主管', '--password-stdin'], '\n')
    expect(emptyPassword.status).not.toBe(0)
    expect(await testApp.prisma.adminUser.count()).toBe(0)

    const created = runBootstrap(
      ['--email', email.toUpperCase(), '--display-name', '  第一位主管 ', '--password-stdin'],
      `${BOOTSTRAP_PASSWORD}\n`,
    )
    expect(created.status, created.output).toBe(0)
    expect(created.output).not.toContain(BOOTSTRAP_PASSWORD)

    const users = await testApp.prisma.adminUser.findMany()
    expect(users).toHaveLength(1)
    expect(users[0]).toMatchObject({ emailNormalized: email, displayName: '第一位主管', role: 'SUPERVISOR', status: 'ACTIVE' })
    expect(users[0]?.passwordHash).toMatch(/^\$argon2id\$/)

    const { agent } = await loginAs(testApp, { email, password: BOOTSTRAP_PASSWORD })
    const me = await agent.get('/api/v1/auth/me').expect(200)
    expect(readPath(me.body, 'data', 'role')).toBe('SUPERVISOR')

    // 已有啟用中的主管：拒絕再次 bootstrap
    const again = runBootstrap(
      ['--email', uniqueEmail('boot2'), '--display-name', '第二位', '--password-stdin'],
      `${BOOTSTRAP_PASSWORD}\n`,
    )
    expect(again.status).not.toBe(0)
    expect(again.output).toContain('已有啟用中的管理員')
    expect(await testApp.prisma.adminUser.count()).toBe(1)

    const audit = await testApp.prisma.auditLog.findMany({ where: { action: 'admin_user.bootstrapped' } })
    expect(audit).toHaveLength(1)
  })

  it('主管邀請（未指定角色時為管理員 SUPERVISOR）→ 收信 → 接受邀請設定密碼 → 新帳號登入', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR', displayName: '王主管' })
    const { agent } = await loginAs(testApp, supervisor)
    const email = uniqueEmail('invitee')

    const invited = await agent
      .post('/api/v1/admin/users')
      .send({ email: `  ${email.toUpperCase()} `, displayName: '新同工' })
      .expect(201)
    const userId = readString(invited.body, 'data', 'id')
    expect(readPath(invited.body, 'data')).toMatchObject({
      email,
      displayName: '新同工',
      role: 'SUPERVISOR',
      status: 'INVITED',
      invitation: { deliveryStatus: 'SENT', expired: false },
    })
    const expiresAt = new Date(readString(invited.body, 'data', 'invitation', 'expiresAt')).getTime()
    expect(expiresAt - Date.now()).toBeGreaterThan(23.9 * 60 * 60 * 1000)
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000)

    const mail = await waitForMail(email)
    expect(mail.subject).toContain('帳號邀請')
    expect(mail.text).toContain('王主管')
    expect(mail.text).toContain('「管理員」')
    const token = extractToken(mail, testApp.config.http.appOrigin, '/admin/accept-invite')

    // 資料庫只存 SHA-256，不存明碼
    const stored = await testApp.prisma.authToken.findMany({ where: { userId } })
    expect(stored).toHaveLength(1)
    expect(stored[0]?.tokenHash).toBe(sha256Hex(token))
    expect(JSON.stringify(stored)).not.toContain(token)

    // 尚未接受前不能登入
    const guest = await guestAgent(testApp)
    const early = await guest.post('/api/v1/auth/login').send({ email, password: NEW_PASSWORD })
    expect(early.status).toBe(401)

    await (await guestAgent(testApp)).post('/api/v1/auth/accept-invite').send({ token, newPassword: NEW_PASSWORD }).expect(204)

    const account = await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: userId } })
    expect(account.status).toBe('ACTIVE')
    expect(account.passwordHash).toMatch(/^\$argon2id\$/)

    const { agent: newcomer } = await loginAs(testApp, { email, password: NEW_PASSWORD })
    const me = await newcomer.get('/api/v1/auth/me').expect(200)
    expect(readPath(me.body, 'data')).toMatchObject({ id: userId, email, displayName: '新同工', role: 'SUPERVISOR' })

    // 列表反映已啟用、不再有邀請
    const list = await agent.get('/api/v1/admin/users').query({ q: email }).expect(200)
    expect(readPath(list.body, 'data', '0', 'status')).toBe('ACTIVE')
    expect(readPath(list.body, 'data', '0', 'invitation')).toBeNull()

    const actions = (await testApp.prisma.auditLog.findMany({ where: { resourceId: userId }, orderBy: { createdAt: 'asc' } })).map(
      (log) => log.action,
    )
    expect(actions).toEqual(expect.arrayContaining(['admin_user.invited', 'admin_user.invite_mail_sent', 'auth.invite_accepted']))
    const auditText = JSON.stringify(await testApp.prisma.auditLog.findMany())
    expect(auditText).not.toContain(token)
    expect(auditText).not.toContain(NEW_PASSWORD)
  })

  it('仍接受明確指定角色（舊的一般管理員 ADMIN）；重複 email 回 409 並指出欄位', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(testApp, supervisor)
    const email = uniqueEmail('lead')

    const invited = await agent.post('/api/v1/admin/users').send({ email, displayName: '舊式帳號', role: 'ADMIN' }).expect(201)
    expect(readPath(invited.body, 'data', 'role')).toBe('ADMIN')
    const mail = await waitForMail(email)
    expect(mail.text).toContain('「一般管理員（不能發布）」')

    const duplicate = await agent.post('/api/v1/admin/users').send({ email: email.toUpperCase(), displayName: '重複' })
    expect(duplicate.status).toBe(409)
    expect(errorCode(duplicate.body)).toBe('CONFLICT')
    expect(readPath(duplicate.body, 'error', 'fieldErrors', 'email')).toBeDefined()
  })

  it('列表：篩選、排序、分頁', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR', displayName: '甲主管' })
    await createAdminUser(testApp.prisma, { displayName: '乙管理員' })
    await createAdminUser(testApp.prisma, { displayName: '丙管理員', status: 'DISABLED' })
    await createAdminUser(testApp.prisma, { displayName: '丁邀請', status: 'INVITED', password: null })
    const { agent } = await loginAs(testApp, supervisor)

    const all = await agent.get('/api/v1/admin/users').query({ pageSize: 2, sort: 'displayName', order: 'asc' }).expect(200)
    expect(readPath(all.body, 'meta')).toEqual({ page: 1, pageSize: 2, total: 4 })
    expect(readPath(all.body, 'data', 'length')).toBe(2)

    const disabled = await agent.get('/api/v1/admin/users').query({ status: 'DISABLED' }).expect(200)
    expect(readPath(disabled.body, 'meta', 'total')).toBe(1)
    expect(readPath(disabled.body, 'data', '0', 'displayName')).toBe('丙管理員')

    const supervisors = await agent.get('/api/v1/admin/users').query({ role: 'SUPERVISOR' }).expect(200)
    expect(readPath(supervisors.body, 'meta', 'total')).toBe(1)

    const search = await agent.get('/api/v1/admin/users').query({ q: '乙' }).expect(200)
    expect(readPath(search.body, 'data', '0', 'displayName')).toBe('乙管理員')

    const invalid = await agent.get('/api/v1/admin/users').query({ sort: 'passwordHash' })
    expect(invalid.status).toBe(400)
    expect(errorCode(invalid.body)).toBe('VALIDATION_ERROR')

    const missing = await agent.get('/api/v1/admin/users/not-a-uuid')
    expect(missing.status).toBe(404)
  })
})
