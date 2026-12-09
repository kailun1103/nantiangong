import { randomUUID } from 'node:crypto'
import request from 'supertest'
import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CSRF_HEADER } from '../../src/modules/auth/auth.constants'
import {
  createAdminUser,
  createTestApp,
  DEFAULT_TEST_PASSWORD,
  errorCode,
  getCsrf,
  loginAs,
  readPath,
  resetDatabase,
  type TestApp,
} from '../helpers'
import { guestAgent, NEW_PASSWORD, uniqueEmail } from './support'

type Method = 'get' | 'post' | 'patch'

interface Endpoint {
  method: Method
  path: (id: string) => string
  body?: object
}

// 帳號管理端點（全部限主管）
const ADMIN_USER_ENDPOINTS: Endpoint[] = [
  { method: 'get', path: () => '/api/v1/admin/users' },
  { method: 'get', path: (id) => `/api/v1/admin/users/${id}` },
  { method: 'post', path: () => '/api/v1/admin/users', body: { email: 'someone@accounts.test', displayName: '某人' } },
  { method: 'patch', path: (id) => `/api/v1/admin/users/${id}`, body: { displayName: '改名' } },
  { method: 'post', path: (id) => `/api/v1/admin/users/${id}/resend-invite` },
  { method: 'post', path: (id) => `/api/v1/admin/users/${id}/revoke-sessions` },
]

// 需登入的本人端點
const SELF_ENDPOINTS: Endpoint[] = [
  {
    method: 'post',
    path: () => '/api/v1/auth/change-password',
    body: { currentPassword: DEFAULT_TEST_PASSWORD, newPassword: NEW_PASSWORD },
  },
  { method: 'patch', path: () => '/api/v1/auth/me', body: { displayName: '新名字' } },
]

// 公開表單（需 CSRF token 與同源 Origin）
const PUBLIC_FORMS: Endpoint[] = [
  { method: 'post', path: () => '/api/v1/auth/forgot-password', body: { email: 'nobody@accounts.test' } },
  { method: 'post', path: () => '/api/v1/auth/reset-password', body: { token: 'x'.repeat(43), newPassword: NEW_PASSWORD } },
  { method: 'post', path: () => '/api/v1/auth/accept-invite', body: { token: 'x'.repeat(43), newPassword: NEW_PASSWORD } },
]

function send(agent: TestAgent, endpoint: Endpoint, id: string) {
  const path = endpoint.path(id)
  switch (endpoint.method) {
    case 'get':
      return agent.get(path)
    case 'post':
      return agent.post(path).send(endpoint.body ?? {})
    case 'patch':
      return agent.patch(path).send(endpoint.body ?? {})
  }
}

describe('A02：帳號端點的 401／403／CSRF', () => {
  let testApp: TestApp
  let origin: string

  beforeAll(async () => {
    testApp = await createTestApp()
    origin = testApp.config.http.appOrigin
  })

  afterAll(async () => {
    await testApp.close()
  })

  beforeEach(async () => {
    await resetDatabase(testApp.prisma)
  })

  it('未登入：帳號管理與本人端點一律 401', async () => {
    const target = await createAdminUser(testApp.prisma, { status: 'INVITED', password: null })
    const anonymous = await guestAgent(testApp)
    for (const endpoint of [...ADMIN_USER_ENDPOINTS, ...SELF_ENDPOINTS]) {
      const response = await send(anonymous, endpoint, target.id)
      expect(response.status, `${endpoint.method} ${endpoint.path(target.id)}`).toBe(401)
      expect(errorCode(response.body)).toBe('UNAUTHENTICATED')
    }
  })

  it('一般管理員：帳號管理一律 403，資料不變', async () => {
    const target = await createAdminUser(testApp.prisma, { status: 'INVITED', password: null, displayName: '原名' })
    const admin = await createAdminUser(testApp.prisma, { role: 'ADMIN' })
    const { agent } = await loginAs(testApp, admin)
    for (const endpoint of ADMIN_USER_ENDPOINTS) {
      const response = await send(agent, endpoint, target.id)
      expect(response.status, `${endpoint.method} ${endpoint.path(target.id)}`).toBe(403)
      expect(errorCode(response.body)).toBe('FORBIDDEN')
    }
    const after = await testApp.prisma.adminUser.findUniqueOrThrow({ where: { id: target.id } })
    expect(after.displayName).toBe('原名')
    expect(await testApp.prisma.adminUser.count()).toBe(2)
    expect(await testApp.prisma.authToken.count()).toBe(0)
  })

  it('一般管理員可以修改自己的顯示名稱', async () => {
    const admin = await createAdminUser(testApp.prisma, { role: 'ADMIN', displayName: '舊名' })
    const { agent } = await loginAs(testApp, admin)
    const response = await agent.patch('/api/v1/auth/me').send({ displayName: '  新名 ' }).expect(200)
    expect(readPath(response.body, 'data', 'displayName')).toBe('新名')
    const me = await agent.get('/api/v1/auth/me').expect(200)
    expect(readPath(me.body, 'data', 'displayName')).toBe('新名')

    const empty = await agent.patch('/api/v1/auth/me').send({ displayName: '   ' })
    expect(empty.status).toBe(400)
    expect(readPath(empty.body, 'error', 'fieldErrors', 'displayName')).toBeDefined()
  })

  it('已登入但缺少或錯誤的 CSRF token：變更請求 403 CSRF_INVALID', async () => {
    const target = await createAdminUser(testApp.prisma, { status: 'INVITED', password: null })
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(testApp, supervisor)
    const mutating = [...ADMIN_USER_ENDPOINTS, ...SELF_ENDPOINTS].filter((endpoint) => endpoint.method !== 'get')

    for (const endpoint of mutating) {
      const path = endpoint.path(target.id)
      const withoutToken = await agent[endpoint.method](path).unset(CSRF_HEADER).send(endpoint.body ?? {})
      expect(withoutToken.status, `${endpoint.method} ${path}（無 token）`).toBe(403)
      expect(errorCode(withoutToken.body)).toBe('CSRF_INVALID')

      const wrongToken = await agent[endpoint.method](path).set(CSRF_HEADER, 'wrong-token').send(endpoint.body ?? {})
      expect(wrongToken.status, `${endpoint.method} ${path}（錯誤 token）`).toBe(403)
      expect(errorCode(wrongToken.body)).toBe('CSRF_INVALID')

      const wrongOrigin = await agent[endpoint.method](path).set('Origin', 'http://evil.example').send(endpoint.body ?? {})
      expect(wrongOrigin.status, `${endpoint.method} ${path}（錯誤 Origin）`).toBe(403)
      expect(errorCode(wrongOrigin.body)).toBe('CSRF_INVALID')
    }
    // 全部被擋下：沒有建立帳號、沒有改名、密碼未變
    expect(await testApp.prisma.adminUser.count()).toBe(2)
    await loginAs(testApp, supervisor)
  })

  it('公開表單：缺 CSRF token、錯誤 token 或跨站 Origin 都被拒', async () => {
    for (const endpoint of PUBLIC_FORMS) {
      const path = endpoint.path('')
      const bare = await request(testApp.app.getHttpServer()).post(path).set('Origin', origin).send(endpoint.body ?? {})
      expect(bare.status, `${path}（無 session）`).toBe(403)
      expect(errorCode(bare.body)).toBe('CSRF_INVALID')

      const { agent, csrfToken } = await getCsrf(testApp)
      const wrongToken = await agent.post(path).set('Origin', origin).set(CSRF_HEADER, `${csrfToken}x`).send(endpoint.body ?? {})
      expect(wrongToken.status, `${path}（錯誤 token）`).toBe(403)
      expect(errorCode(wrongToken.body)).toBe('CSRF_INVALID')

      const crossSite = await agent.post(path).set('Origin', 'http://evil.example').set(CSRF_HEADER, csrfToken).send(endpoint.body ?? {})
      expect(crossSite.status, `${path}（跨站）`).toBe(403)
      expect(errorCode(crossSite.body)).toBe('CSRF_INVALID')
    }
  })

  it('主管可操作；不存在的帳號回 404', async () => {
    const supervisor = await createAdminUser(testApp.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(testApp, supervisor)
    await agent.get('/api/v1/admin/users').expect(200)
    const missing = randomUUID()
    expect((await agent.get(`/api/v1/admin/users/${missing}`)).status).toBe(404)
    expect((await agent.patch(`/api/v1/admin/users/${missing}`).send({ displayName: '某人' })).status).toBe(404)
    expect((await agent.post(`/api/v1/admin/users/${missing}/resend-invite`)).status).toBe(404)
    expect((await agent.post(`/api/v1/admin/users/${missing}/revoke-sessions`)).status).toBe(404)
  })

  it('限流：忘記密碼、重設、接受邀請與邀請超過次數回 429', async () => {
    const limited = await createTestApp({ env: { RATE_LIMIT_PUBLIC_LIMIT: '2' } })
    try {
      for (const endpoint of PUBLIC_FORMS) {
        const agent = await guestAgent(limited)
        for (let i = 0; i < 2; i += 1) {
          const response = await send(agent, endpoint, '')
          expect(response.status, endpoint.path('')).not.toBe(429)
        }
        const blocked = await send(agent, endpoint, '')
        expect(blocked.status, endpoint.path('')).toBe(429)
        expect(errorCode(blocked.body)).toBe('RATE_LIMITED')
        expect(blocked.headers['retry-after']).toBeDefined()
      }

      const supervisor = await createAdminUser(limited.prisma, { role: 'SUPERVISOR' })
      const { agent } = await loginAs(limited, supervisor)
      for (let i = 0; i < 2; i += 1) {
        await agent.post('/api/v1/admin/users').send({ email: uniqueEmail('rate'), displayName: `限流 ${i}` }).expect(201)
      }
      const blocked = await agent.post('/api/v1/admin/users').send({ email: uniqueEmail('rate'), displayName: '限流 3' })
      expect(blocked.status).toBe(429)
    } finally {
      await limited.close()
    }
  })
})
