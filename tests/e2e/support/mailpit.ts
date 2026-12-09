import { getE2EEnvironment } from './env.ts'

/*
 * Mailpit REST API helper（v1.29：/api/v1/search、/api/v1/message/{ID}）。
 * 開發與 E2E 共用同一個 Mailpit，測試之間靠「每個測試唯一的收件人」隔離，不清空信箱。
 * 系統信中的一次性連結把 token 放在 URL fragment（#token=…），用 fragmentToken() 取出。
 */

export interface MailMessage {
  id: string
  subject: string
  /** 收件人 email（小寫） */
  to: string[]
  /** Mailpit 收到信的時間 */
  created: Date
  text: string
  html: string
}

export interface WaitForEmailOptions {
  /** 主旨包含此字串或符合此 regex */
  subject?: string | RegExp
  /** 只看這個時間之後收到的信（例：重寄後要拿新信） */
  after?: Date
  /** 預設 15 秒 */
  timeoutMs?: number
}

interface MessageSummary {
  id: string
  subject: string
  to: string[]
  created: Date
}

const POLL_INTERVAL_MS = 250

/** 列出寄給某收件人的所有信（新到舊，含內文）；可用來斷言「沒有寄信」 */
export async function listEmails(to: string): Promise<MailMessage[]> {
  const summaries = await searchByRecipient(to)
  return Promise.all(summaries.map(getMessage))
}

/** 等待寄給某收件人的信，回傳最新一封符合條件者；逾時拋錯 */
export async function waitForEmail(to: string, options: WaitForEmailOptions = {}): Promise<MailMessage> {
  const timeoutMs = options.timeoutMs ?? 15_000
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const match = (await searchByRecipient(to)).find((summary) => matchesSummary(summary, options))
    if (match) return getMessage(match)
    if (Date.now() >= deadline) {
      const subject = options.subject === undefined ? '' : `、主旨 ${String(options.subject)}`
      throw new Error(`等待 ${timeoutMs}ms 仍未收到寄給 ${to}${subject} 的信`)
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
  }
}

/** 取出信中所有 http(s) 連結（純文字優先，再補 HTML 內的），去除重複 */
export function extractLinks(message: MailMessage): string[] {
  const links = new Set<string>()
  // 只收 URL 合法字元，避免把中文標點或 HTML 引號吃進去
  const pattern = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]+/g
  for (const source of [message.text, decodeHtmlEntities(message.html)]) {
    for (const match of source.matchAll(pattern)) {
      links.add(match[0].replace(/[.,;:!?)]+$/, ''))
    }
  }
  return [...links]
}

/** 找出 pathname 符合的連結（例：findLink(mail, '/admin/accept-invite')）；找不到拋錯並列出信中連結 */
export function findLink(message: MailMessage, pathname: string | RegExp): URL {
  const links = extractLinks(message).map((link) => new URL(link))
  const found = links.find((url) => (typeof pathname === 'string' ? url.pathname === pathname : pathname.test(url.pathname)))
  if (!found) {
    throw new Error(`信「${message.subject}」中找不到 ${String(pathname)} 的連結；信中連結：${links.map((url) => url.href).join(', ') || '（無）'}`)
  }
  return found
}

/** 取出 URL fragment 內的 token：支援 #token=xxx（可指定 key）與整段 #xxx */
export function fragmentToken(link: URL | string, key = 'token'): string {
  const hash = (typeof link === 'string' ? new URL(link) : link).hash.replace(/^#/, '')
  const token = hash.includes('=') ? new URLSearchParams(hash).get(key) : hash
  if (!token) throw new Error(`連結的 fragment 沒有 ${key}：${String(link)}`)
  return token
}

// ── Mailpit API ─────────────────────────────────────────────

async function mailpitGet(pathname: string): Promise<unknown> {
  const url = new URL(pathname, getE2EEnvironment().mailpitUrl)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Mailpit ${url.pathname} 回應 ${response.status}：${await response.text()}`)
  return response.json()
}

async function searchByRecipient(to: string): Promise<MessageSummary[]> {
  const address = to.trim().toLowerCase()
  const query = new URLSearchParams({ query: `to:"${address}"`, limit: '50' })
  const body = await mailpitGet(`/api/v1/search?${query.toString()}`)
  const messages = isRecord(body) && Array.isArray(body.messages) ? body.messages : []
  return (
    messages
      .map(toSummary)
      .filter((summary): summary is MessageSummary => summary !== undefined)
      // Mailpit 的 to: 是部分比對，這裡再做完整比對
      .filter((summary) => summary.to.includes(address))
      .sort((left, right) => right.created.getTime() - left.created.getTime())
  )
}

async function getMessage(summary: MessageSummary): Promise<MailMessage> {
  const body = await mailpitGet(`/api/v1/message/${encodeURIComponent(summary.id)}`)
  if (!isRecord(body)) throw new Error(`Mailpit 信件 ${summary.id} 格式不符`)
  return {
    ...summary,
    text: stringField(body, 'Text'),
    html: stringField(body, 'HTML'),
  }
}

function matchesSummary(summary: MessageSummary, options: WaitForEmailOptions): boolean {
  if (options.after && summary.created.getTime() < options.after.getTime()) return false
  if (options.subject === undefined) return true
  return typeof options.subject === 'string' ? summary.subject.includes(options.subject) : options.subject.test(summary.subject)
}

function toSummary(value: unknown): MessageSummary | undefined {
  if (!isRecord(value) || typeof value.ID !== 'string') return undefined
  return {
    id: value.ID,
    subject: stringField(value, 'Subject'),
    to: addresses(value.To),
    created: new Date(stringField(value, 'Created')),
  }
}

function addresses(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => (isRecord(entry) && typeof entry.Address === 'string' ? [entry.Address.toLowerCase()] : []))
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value : ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function decodeHtmlEntities(html: string): string {
  return html
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
}
