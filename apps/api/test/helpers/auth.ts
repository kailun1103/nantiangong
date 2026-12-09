import request from 'supertest'
import type TestAgent from 'supertest/lib/agent'
import { CSRF_HEADER } from '../../src/modules/auth/auth.constants'
import { readString } from './json'
import type { TestApp } from './test-app'

export interface LoggedInAgent {
  // 已帶 Cookie、X-CSRF-Token 與同源 Origin 的 agent，可直接呼叫後台 API
  agent: TestAgent
  csrfToken: string
  userId: string
}

// 取得 CSRF token（建立匿名 session），回傳帶 Cookie 的 agent 與 token
export async function getCsrf(testApp: TestApp, agent?: TestAgent): Promise<{ agent: TestAgent; csrfToken: string }> {
  const client = agent ?? request.agent(testApp.app.getHttpServer())
  const response = await client.get('/api/v1/auth/csrf').expect(200)
  return { agent: client, csrfToken: readString(response.body, 'data', 'token') }
}

// 以帳密登入；失敗會拋出含狀態碼與內容的錯誤
// 用法：const { agent } = await loginAs(testApp, user)；await agent.post('/api/v1/admin/...').send(body).expect(201)
export async function loginAs(
  testApp: TestApp,
  credentials: { email: string; password: string | null },
): Promise<LoggedInAgent> {
  if (credentials.password === null) throw new Error('此帳號沒有密碼，無法登入')
  const { agent, csrfToken } = await getCsrf(testApp)
  const origin = testApp.config.http.appOrigin
  const response = await agent
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .set(CSRF_HEADER, csrfToken)
    .send({ email: credentials.email, password: credentials.password })
  if (response.status !== 200) {
    throw new Error(`登入失敗（${response.status}）：${JSON.stringify(response.body)}`)
  }
  const nextToken = readString(response.body, 'data', 'csrfToken')
  agent.set('Origin', origin).set(CSRF_HEADER, nextToken)
  return { agent, csrfToken: nextToken, userId: readString(response.body, 'data', 'user', 'id') }
}
