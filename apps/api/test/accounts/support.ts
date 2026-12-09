import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import request from 'supertest'
import type TestAgent from 'supertest/lib/agent'
import { expect } from 'vitest'
import { CSRF_HEADER } from '../../src/modules/auth/auth.constants'
import { getCsrf, readPath, readString, type TestApp } from '../helpers'

// accounts 整合測試共用工具：Mailpit 取信、從信件取出 token、匿名表單 agent

const MAILPIT_API = process.env.MAILPIT_API_URL ?? 'http://127.0.0.1:8025/api/v1'

export const NEW_PASSWORD = 'a brand new passphrase 2026'

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${randomUUID()}@accounts.test`
}

interface MailSummary {
  id: string
  subject: string
}

export interface MailMessage {
  id: string
  subject: string
  text: string
  html: string
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Mailpit 回應 ${response.status}：${url}`)
  return response.json()
}

async function searchMessages(to: string): Promise<MailSummary[]> {
  const query = encodeURIComponent(`to:"${to}"`)
  const body = await fetchJson(`${MAILPIT_API}/search?query=${query}&limit=50`)
  const messages = readPath(body, 'messages')
  if (!Array.isArray(messages)) return []
  return messages.map((message: unknown) => ({
    id: readString(message, 'ID'),
    subject: readString(message, 'Subject'),
  }))
}

async function getMessage(id: string): Promise<MailMessage> {
  const body = await fetchJson(`${MAILPIT_API}/message/${encodeURIComponent(id)}`)
  return {
    id,
    subject: readString(body, 'Subject'),
    text: readString(body, 'Text'),
    html: readString(body, 'HTML'),
  }
}

// 等待收件人至少收到 count 封信，回傳最新的一封（Mailpit 依時間新到舊排序）
export async function waitForMail(to: string, count = 1, timeoutMs = 15_000): Promise<MailMessage> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const messages = await searchMessages(to)
    const [latest] = messages
    if (messages.length >= count && latest !== undefined) return getMessage(latest.id)
    if (Date.now() > deadline) throw new Error(`等待 ${to} 的第 ${count} 封信逾時（目前 ${messages.length} 封）`)
    await delay(200)
  }
}

export async function countMail(to: string): Promise<number> {
  return (await searchMessages(to)).length
}

// 從信件內文取出 fragment 內的 token，並確認連結格式為 ${APP_ORIGIN}${path}#token=…
export function extractToken(message: MailMessage, appOrigin: string, path: string): string {
  const pattern = new RegExp(`${escapeRegExp(appOrigin)}${escapeRegExp(path)}#token=([A-Za-z0-9_-]+)`)
  const match = pattern.exec(message.text)
  const token = match?.[1]
  if (token === undefined) throw new Error(`信件中找不到 ${path} 連結：${message.text}`)
  // 網址的路徑與查詢字串不含 token（只在 fragment）
  expect(message.text).not.toMatch(new RegExp(`[?&]token=`))
  return token
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 未登入的匿名 agent，已取得 CSRF token 並帶同源 Origin（公開表單用）
export async function guestAgent(testApp: TestApp): Promise<TestAgent> {
  const { agent, csrfToken } = await getCsrf(testApp, request.agent(testApp.app.getHttpServer()))
  agent.set('Origin', testApp.config.http.appOrigin).set(CSRF_HEADER, csrfToken)
  return agent
}

// 取得一個目前沒有程式監聽的本機 port（模擬 SMTP 關閉）
export async function closedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        server.close()
        reject(new Error('無法取得 port'))
        return
      }
      server.close(() => resolve(address.port))
    })
  })
}
