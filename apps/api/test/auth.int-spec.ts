import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CSRF_HEADER, SESSION_COOKIE_NAME } from '../src/modules/auth/auth.constants'
import {
  createAdminUser,
  createTestApp,
  DEFAULT_TEST_PASSWORD,
  errorCode,
  getCsrf,
  loginAs,
  readPath,
  readString,
  resetDatabase,
  type TestApp,
} from './helpers'
import { ProbeController } from './support/probe.controllers'

const INVALID_CREDENTIALS = '電子郵件或密碼不正確'

function sessionCookie(setCookie: unknown): string | undefined {
  const values = Array.isArray(setCookie) ? setCookie : [setCookie]
  return values.find((value): value is string => typeof value === 'string' && value.startsWith(`${SESSION_COOKIE_NAME}=`))
}

describe('登入、Session 與權限', () => {
  let testApp: TestApp
  let origin: string

  beforeAll(async () => {
    testApp = await createTestApp({ controllers: [ProbeController] })
    origin = testApp.config.http.appOrigin
  })

  afterAll(async () => {
    await testApp.close()
  })

  beforeEach(async () => {
    await resetDatabase(testApp.prisma)
  })

  it('登入成功：回傳使用者與新的 CSRF token，/auth/me 取得目前使用者，並寫入稽核', async () => {
    const user = await createAdminUser(testApp.prisma, { email: 'Supervisor@Example.Test', role: 'SUPERVISOR' })
    const { agent, csrfToken } = await getCsrf(testApp)
    const response = await agent
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .set(CSRF_HEADER, csrfToken)
      .send({ email: '  SUPERVISOR@example.test ', password: DEFAULT_TEST_PASSWORD })
      .expect(200)

    expect(readPath(response.body, 'data', 'user')).toEqual({
      id: user.id,
      email: 'supervisor@example.test',
      displayName: user.displayName,
      role: 'SUPERVISOR',
    })
    const newToken = readString(response.body, 'data', 'csrfToken')
    expect(newToken).not.toBe(csrfToken)

    const cookie = sessionCookie(response.headers['set-cookie'])
    expect(cookie).toBeDefined()
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\//)
    expect(cookie).toMatch(/Expires=/)

    const me = await agent.get('/api/v1/auth/me').expect(200)
    expect(readPath(me.body, 'data')).toEqual({
      id: user.id,
      email: 'supervisor@example.test',
      displayName: user.displayName,
      role: 'SUPERVISOR',
    })

    const audit = await testApp.prisma.auditLog.findMany({ where: { actorId: user.id } })
    expect(audit.map((log) => log.action)).toEqual(['auth.login'])
  })

  it('登入時更換 session ID，登入前的 CSRF token 不能再用', async () => {
    const user = await createAdminUser(testApp.prisma)
    const { agent, csrfToken } = await getCsrf(testApp)
    const before = await testApp.prisma.adminSession.findMany({ select: { sid: true } })
    const login = await agent
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .set(CSRF_HEADER, csrfToken)
      .send({ email: user.email, password: DEFAULT_TEST_PASSWORD })
      .expect(200)
    const after = await testApp.prisma.adminSession.findMany({ select: { sid: true, sess: true } })
    expect(before).toHaveLength(1)
    expect(after).toHaveLength(1)
    expect(after[0]?.sid).not.toBe(before[0]?.sid)
    expect(sessionCookie(login.headers['set-cookie'])).toBeDefined()

    await agent
      .post('/api/v1/test-probe/echo')
      .set('Origin', origin)
      .set(CSRF_HEADER, csrfToken)
      .send({ name: 'a', contact: { phone: '0912345678' } })
      .expect(403)
  })

  it('密碼錯誤、帳號不存在、停用或未啟用帳號：一律 401 且訊息相同', async () => {
    const active = await createAdminUser(testApp.prisma)
    const disabled = await createAdminUser(testApp.prisma, { status: 'DISABLED' })
    const invited = await createAdminUser(testApp.prisma, { status: 'INVITED', password: null })
    const attempts = [
      { email: active.email, password: 'wrong password' },
      { email: 'nobody@example.test', password: DEFAULT_TEST_PASSWORD },
      { email: disabled.email, password: DEFAULT_TEST_PASSWORD },
      { email: invited.email, password: DEFAULT_TEST_PASSWORD },
    ]
    for (const attempt of attempts) {
      const { agent, csrfToken } = await getCsrf(testApp)
      const response = await agent
        .post('/api/v1/auth/login')
        .set('Origin', origin)
        .set(CSRF_HEADER, csrfToken)
        .send(attempt)
        .expect(401)
      expect(response.body).toEqual({
        error: {
          code: 'UNAUTHENTICATED',
          message: INVALID_CREDENTIALS,
          fieldErrors: {},
          requestId: response.headers['x-request-id'],
        },
      })
    }
  })

  it('登入欄位驗證失敗回 400 VALIDATION_ERROR 與欄位錯誤', async () => {
    const { agent, csrfToken } = await getCsrf(testApp)
    const response = await agent
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .set(CSRF_HEADER, csrfToken)
      .send({ email: 'not-an-email', password: '' })
      .expect(400)
    expect(errorCode(response.body)).toBe('VALIDATION_ERROR')
    expect(readPath(response.body, 'error', 'fieldErrors')).toEqual({
      email: ['電子郵件格式不正確'],
      password: ['請輸入密碼'],
    })
  })

  it('未登入存取私人端點回 401 UNAUTHENTICATED', async () => {
    const me = await testApp.http().get('/api/v1/auth/me').expect(401)
    expect(errorCode(me.body)).toBe('UNAUTHENTICATED')
    const { agent } = await getCsrf(testApp)
    const withAnonymousSession = await agent.get('/api/v1/test-probe/supervisor').expect(401)
    expect(errorCode(withAnonymousSession.body)).toBe('UNAUTHENTICATED')
  })

  it('ADMIN 存取主管端點回 403 FORBIDDEN；SUPERVISOR 可通過', async () => {
    const admin = await createAdminUser(testApp.prisma, { role: 'ADMIN' })
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const adminSession = await loginAs(testApp, admin)
    const denied = await adminSession.agent.get('/api/v1/test-probe/supervisor').expect(403)
    expect(errorCode(denied.body)).toBe('FORBIDDEN')

    const supervisorSession = await loginAs(testApp, supervisor)
    const allowed = await supervisorSession.agent.get('/api/v1/test-probe/supervisor').expect(200)
    expect(readPath(allowed.body, 'data', 'id')).toBe(supervisor.id)
  })

  it('缺少或錯誤的 CSRF token 回 403 CSRF_INVALID（含登入）', async () => {
    const user = await createAdminUser(testApp.prisma)
    const { agent, csrfToken } = await getCsrf(testApp)

    const missing = await agent
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email: user.email, password: DEFAULT_TEST_PASSWORD })
      .expect(403)
    expect(errorCode(missing.body)).toBe('CSRF_INVALID')

    const wrong = await agent
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .set(CSRF_HEADER, `${csrfToken}x`)
      .send({ email: user.email, password: DEFAULT_TEST_PASSWORD })
      .expect(403)
    expect(errorCode(wrong.body)).toBe('CSRF_INVALID')

    // 沒有 session（沒有 Cookie）時即使帶 token 也不通過
    await testApp
      .http()
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .set(CSRF_HEADER, csrfToken)
      .send({ email: user.email, password: DEFAULT_TEST_PASSWORD })
      .expect(403)

    const { agent: loggedIn } = await loginAs(testApp, user)
    const body = { name: '王小明', contact: { phone: '0912345678' } }
    await loggedIn.post('/api/v1/test-probe/echo').send(body).expect(201)
    const noToken = await loggedIn.post('/api/v1/test-probe/echo').unset(CSRF_HEADER).send(body).expect(403)
    expect(errorCode(noToken.body)).toBe('CSRF_INVALID')
    await loggedIn.post('/api/v1/test-probe/echo').set(CSRF_HEADER, 'forged').send(body).expect(403)
  })

  it('Origin／Referer 必須等於 APP_ORIGIN；@SkipCsrf 端點仍檢查來源', async () => {
    const user = await createAdminUser(testApp.prisma)
    const { agent } = await loginAs(testApp, user)
    const body = { name: '王小明', contact: { phone: '0912345678' } }

    const foreign = await agent.post('/api/v1/test-probe/echo').set('Origin', 'https://evil.example').send(body).expect(403)
    expect(errorCode(foreign.body)).toBe('CSRF_INVALID')
    await agent.post('/api/v1/test-probe/echo').unset('Origin').set('Referer', `${origin}/admin/appointments`).send(body).expect(201)
    await agent.post('/api/v1/test-probe/echo').unset('Origin').send(body).expect(403)

    await testApp.http().post('/api/v1/test-probe/public').set('Origin', origin).send(body).expect(201)
    await testApp.http().post('/api/v1/test-probe/public').set('Origin', 'https://evil.example').send(body).expect(403)
    await testApp.http().post('/api/v1/test-probe/public').send(body).expect(403)
  })

  it('auth_version 改變後舊 Cookie 回 401，且 session 已被銷毀', async () => {
    const user = await createAdminUser(testApp.prisma)
    const { agent } = await loginAs(testApp, user)
    await agent.get('/api/v1/auth/me').expect(200)

    await testApp.prisma.adminUser.update({ where: { id: user.id }, data: { authVersion: { increment: 1 } } })
    const revoked = await agent.get('/api/v1/auth/me').expect(401)
    expect(errorCode(revoked.body)).toBe('UNAUTHENTICATED')
    expect(await testApp.prisma.adminSession.count()).toBe(0)

    // 即使恢復版本，舊 session 也不會復活
    await testApp.prisma.adminUser.update({ where: { id: user.id }, data: { authVersion: user.authVersion } })
    await agent.get('/api/v1/auth/me').expect(401)
  })

  it('帳號停用後舊 session 立即失效', async () => {
    const user = await createAdminUser(testApp.prisma)
    const { agent } = await loginAs(testApp, user)
    await testApp.prisma.adminUser.update({ where: { id: user.id }, data: { status: 'DISABLED' } })
    await agent.get('/api/v1/auth/me').expect(401)
  })

  it('logout-all 使其他裝置的 session 失效並遞增 auth_version', async () => {
    const user = await createAdminUser(testApp.prisma)
    const first = await loginAs(testApp, user)
    const second = await loginAs(testApp, user)
    expect(await testApp.prisma.adminSession.count()).toBe(2)

    await first.agent.post('/api/v1/auth/logout-all').expect(204)
    await first.agent.get('/api/v1/auth/me').expect(401)
    await second.agent.get('/api/v1/auth/me').expect(401)
    const updated = await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: user.id } })
    expect(updated.authVersion).toBe(user.authVersion + 1)
    expect(await testApp.prisma.adminSession.count()).toBe(0)
    const audit = await testApp.prisma.auditLog.findMany({ where: { action: 'auth.logout_all' } })
    expect(audit).toHaveLength(1)
  })

  it('logout 只結束目前 session 並清除 Cookie', async () => {
    const user = await createAdminUser(testApp.prisma)
    const first = await loginAs(testApp, user)
    const second = await loginAs(testApp, user)
    const response = await first.agent.post('/api/v1/auth/logout').expect(204)
    expect(sessionCookie(response.headers['set-cookie'])).toMatch(/Expires=Thu, 01 Jan 1970/)
    await first.agent.get('/api/v1/auth/me').expect(401)
    await second.agent.get('/api/v1/auth/me').expect(200)
  })

  it('超過 8 小時絕對期限的 session 回 401', async () => {
    const user = await createAdminUser(testApp.prisma)
    const { agent } = await loginAs(testApp, user)
    await testApp.prisma.$executeRaw`
      UPDATE "admin_sessions"
      SET "sess" = jsonb_set("sess"::jsonb, '{absoluteExpiresAt}', to_jsonb(${Date.now() - 1000}::bigint))::json
    `
    const expired = await agent.get('/api/v1/auth/me').expect(401)
    expect(errorCode(expired.body)).toBe('UNAUTHENTICATED')
    expect(await testApp.prisma.adminSession.count()).toBe(0)
  })

  it('session 的資料庫到期時間固定在登入後 8 小時，不因請求延長', async () => {
    const user = await createAdminUser(testApp.prisma)
    const before = Date.now()
    const { agent } = await loginAs(testApp, user)
    const [stored] = await testApp.prisma.adminSession.findMany()
    const absolute = readPath(stored?.sess, 'absoluteExpiresAt')
    expect(typeof absolute).toBe('number')
    const eightHours = 8 * 60 * 60 * 1000
    expect(Number(absolute) - before).toBeGreaterThanOrEqual(eightHours - 5_000)
    expect(Number(absolute) - before).toBeLessThanOrEqual(eightHours + 5_000)

    await agent.get('/api/v1/auth/me').expect(200)
    const [touched] = await testApp.prisma.adminSession.findMany()
    expect(Math.abs((touched?.expire.getTime() ?? 0) - Number(absolute))).toBeLessThan(2_000)
  })
})

describe('登入限流', () => {
  let testApp: TestApp

  beforeAll(async () => {
    testApp = await createTestApp({ env: { RATE_LIMIT_LOGIN_LIMIT: '3', RATE_LIMIT_LOGIN_TTL_SECONDS: '60' } })
    await resetDatabase(testApp.prisma)
  })

  afterAll(async () => {
    await testApp.close()
  })

  it('超過設定次數回 429 RATE_LIMITED', async () => {
    const origin = testApp.config.http.appOrigin
    const agent = request.agent(testApp.app.getHttpServer())
    const csrf = await agent.get('/api/v1/auth/csrf').expect(200)
    const token = readString(csrf.body, 'data', 'token')
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await agent
        .post('/api/v1/auth/login')
        .set('Origin', origin)
        .set(CSRF_HEADER, token)
        .send({ email: 'nobody@example.test', password: 'wrong' })
        .expect(401)
    }
    const limited = await agent
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .set(CSRF_HEADER, token)
      .send({ email: 'nobody@example.test', password: 'wrong' })
      .expect(429)
    expect(errorCode(limited.body)).toBe('RATE_LIMITED')
    expect(limited.headers['retry-after']).toBeDefined()

    // 其他未標示限流的端點不受影響
    await agent.get('/api/v1/auth/csrf').expect(200)
  })
})
