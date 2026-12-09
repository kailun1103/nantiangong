import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CSRF_HEADER, createCsrfFetch } from './csrf'
import { ApiError, NetworkError, readResponseBody, toApiError } from './errors'

/*
 * 以真實的本機 HTTP 伺服器驗證 CSRF 流程：
 * 取 token、只對變更請求帶 token、token 失效（403 CSRF_INVALID）時重取並重送一次。
 */

interface Recorded {
  method: string
  url: string
  token: string | undefined
  body: string
}

let server: Server
let origin = ''
let issued = 0
let validToken = ''
let rejectNext = false
const requests: Recorded[] = []

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
  return Buffer.concat(chunks).toString('utf8')
}

beforeAll(async () => {
  server = createServer((req, res) => {
    void (async () => {
      const header = req.headers[CSRF_HEADER.toLowerCase()]
      const token = typeof header === 'string' ? header : undefined
      requests.push({ method: req.method ?? '', url: req.url ?? '', token, body: await readBody(req) })

      if (req.url === '/api/v1/auth/csrf') {
        issued += 1
        validToken = `token-${issued}`
        return json(res, 200, { data: { token: validToken } })
      }
      if (req.method === 'GET') return json(res, 200, { data: { ok: true } })
      if (rejectNext || token !== validToken) {
        rejectNext = false
        return json(res, 403, { error: { code: 'CSRF_INVALID', message: 'CSRF token 無效', requestId: 'req-1' } })
      }
      return json(res, 200, { data: { saved: true } })
    })()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address: AddressInfo | string | null = server.address()
  if (!address || typeof address === 'string') throw new Error('測試伺服器沒有取得 port')
  origin = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
})

beforeEach(() => {
  requests.length = 0
  issued = 0
  validToken = ''
  rejectNext = false
})

function post(path: string, body: unknown) {
  return new Request(`${origin}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('CSRF', () => {
  it('GET 不取 token；第一次變更請求前才取，之後沿用', async () => {
    const csrfFetch = createCsrfFetch({ fetch: (request) => fetch(request), csrfUrl: `${origin}/api/v1/auth/csrf` })

    expect((await csrfFetch(new Request(`${origin}/api/v1/items`))).status).toBe(200)
    expect(requests.map((r) => r.url)).toEqual(['/api/v1/items'])

    expect((await csrfFetch(post('/api/v1/items', { name: 'a' }))).status).toBe(200)
    expect((await csrfFetch(post('/api/v1/items', { name: 'b' }))).status).toBe(200)

    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET /api/v1/items',
      'GET /api/v1/auth/csrf',
      'POST /api/v1/items',
      'POST /api/v1/items',
    ])
    expect(requests[2].token).toBe('token-1')
    expect(requests[3].token).toBe('token-1')
  })

  it('收到 403 CSRF_INVALID 時重取 token 並以原本內容重送一次', async () => {
    const csrfFetch = createCsrfFetch({ fetch: (request) => fetch(request), csrfUrl: `${origin}/api/v1/auth/csrf` })
    await csrfFetch(post('/api/v1/items', { name: 'first' }))
    rejectNext = true

    const response = await csrfFetch(post('/api/v1/items', { name: 'retry-me' }))
    expect(response.status).toBe(200)

    const posts = requests.filter((r) => r.method === 'POST')
    expect(posts.map((r) => r.token)).toEqual(['token-1', 'token-1', 'token-2'])
    expect(posts[2].body).toBe(JSON.stringify({ name: 'retry-me' }))
  })

  it('重送後仍失敗就回傳錯誤，不無限重試', async () => {
    const csrfFetch = createCsrfFetch({
      fetch: (request) => {
        // 模擬 session 無法建立：每次重取都拿到馬上失效的 token
        if (request.method === 'POST') rejectNext = true
        return fetch(request)
      },
      csrfUrl: `${origin}/api/v1/auth/csrf`,
    })
    const response = await csrfFetch(post('/api/v1/items', { name: 'x' }))
    expect(response.status).toBe(403)
    const error = toApiError(response, await readResponseBody(response))
    expect(error).toBeInstanceOf(ApiError)
    expect(error.code).toBe('CSRF_INVALID')
    expect(error.requestId).toBe('req-1')
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(2)
  })

  it('reset 後重新取得 token（登入、登出後）', async () => {
    const csrfFetch = createCsrfFetch({ fetch: (request) => fetch(request), csrfUrl: `${origin}/api/v1/auth/csrf` })
    await csrfFetch(post('/api/v1/items', {}))
    csrfFetch.reset()
    await csrfFetch(post('/api/v1/items', {}))
    expect(requests.filter((r) => r.url === '/api/v1/auth/csrf')).toHaveLength(2)
  })

  it('連不到伺服器時丟出 NetworkError', async () => {
    const csrfFetch = createCsrfFetch({ fetch: (request) => fetch(request), csrfUrl: 'http://127.0.0.1:9/csrf' })
    await expect(csrfFetch(new Request('http://127.0.0.1:9/api'))).rejects.toBeInstanceOf(NetworkError)
  })
})

describe('API 錯誤格式', () => {
  it('解析 { error: { code, message, fieldErrors, requestId } }', () => {
    const response = new Response(null, { status: 422 })
    const error = toApiError(response, {
      error: { code: 'VALIDATION_FAILED', message: '資料有誤', fieldErrors: { phone: ['電話格式不正確'], name: '請填寫姓名' }, requestId: 'abc' },
    })
    expect(error).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', message: '資料有誤', requestId: 'abc' })
    expect(error.fieldErrors).toEqual({ phone: '電話格式不正確', name: '請填寫姓名' })
  })

  it('API 的巢狀 fieldErrors 攤平成點分隔路徑', () => {
    const response = new Response(null, { status: 400 })
    const error = toApiError(response, {
      error: {
        code: 'VALIDATION_ERROR',
        message: '輸入資料有誤',
        fieldErrors: {
          name: ['請輸入姓名'],
          contact: { phone: ['電話至少 8 碼', '電話格式不正確'] },
          suitableFor: { '2': ['請填寫內容'] },
          payload: { hero: { images: { '0': { alt: ['請填寫替代文字'] } } } },
        },
        requestId: 'nested',
      },
    })
    expect(error.fieldErrors).toEqual({
      name: '請輸入姓名',
      'contact.phone': '電話至少 8 碼',
      'suitableFor.2': '請填寫內容',
      'payload.hero.images.0.alt': '請填寫替代文字',
    })
  })

  it('非預期格式（例如代理的純文字）仍轉成可顯示的錯誤', () => {
    const response = new Response(null, { status: 502, headers: { 'X-Request-Id': 'rid' } })
    const error = toApiError(response, 'Bad Gateway')
    expect(error).toMatchObject({ status: 502, code: 'HTTP_502', requestId: 'rid' })
    expect(error.message).toContain('稍後再試')
  })
})
