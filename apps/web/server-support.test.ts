import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createApiProxy,
  readInternalApiOrigin,
  readTrustTunnelProxy,
  readWebPort,
  resolveForwardedValues,
  securityHeaders,
} from './server-support.ts'

function request(options: {
  remoteAddress?: string
  encrypted?: boolean
  headers?: Record<string, string | string[]>
}): IncomingMessage {
  const socket = options.encrypted ? { remoteAddress: options.remoteAddress, encrypted: true } : { remoteAddress: options.remoteAddress }
  return { socket, headers: { host: 'temple.example', ...options.headers } } as unknown as IncomingMessage
}

describe('resolveForwardedValues', () => {
  it('預設一律以實際連線為準，忽略瀏覽器自帶的 X-Forwarded-*', () => {
    const req = request({
      remoteAddress: '127.0.0.1',
      headers: { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' },
    })
    expect(resolveForwardedValues(req, false)).toEqual({ for: '127.0.0.1', host: 'temple.example', proto: 'http', port: '80' })
  })

  it('信任通道時，loopback 連線採用 X-Forwarded-For 最後一筆與 X-Forwarded-Proto', () => {
    const req = request({
      remoteAddress: '::1',
      headers: { 'x-forwarded-for': '198.51.100.1, 203.0.113.9', 'x-forwarded-proto': 'https' },
    })
    expect(resolveForwardedValues(req, true)).toEqual({ for: '203.0.113.9', host: 'temple.example', proto: 'https', port: '443' })
  })

  it('信任通道時，非 loopback 連線仍不採用標頭（避免區網直連偽造）', () => {
    const req = request({
      remoteAddress: '192.168.1.20',
      headers: { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' },
    })
    expect(resolveForwardedValues(req, true)).toEqual({ for: '192.168.1.20', host: 'temple.example', proto: 'http', port: '80' })
  })

  it('信任通道時，標頭缺少或格式不對就退回實際連線的值', () => {
    const missing = request({ remoteAddress: '127.0.0.1' })
    expect(resolveForwardedValues(missing, true)).toMatchObject({ for: '127.0.0.1', proto: 'http' })

    const invalid = request({
      remoteAddress: '::ffff:127.0.0.1',
      headers: { 'x-forwarded-for': 'not-an-ip', 'x-forwarded-proto': 'ftp' },
    })
    expect(resolveForwardedValues(invalid, true)).toMatchObject({ for: '::ffff:127.0.0.1', proto: 'http' })
  })

  it('Host 帶 port 時沿用；TLS 直連視為 https', () => {
    const req = request({ remoteAddress: '203.0.113.9', encrypted: true, headers: { host: 'temple.example:8443' } })
    expect(resolveForwardedValues(req, false)).toEqual({ for: '203.0.113.9', host: 'temple.example:8443', proto: 'https', port: '8443' })
  })
})

describe('readTrustTunnelProxy', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('未設定或 false 為 false，true 為 true', () => {
    vi.stubEnv('TRUST_TUNNEL_PROXY', undefined)
    expect(readTrustTunnelProxy()).toBe(false)
    vi.stubEnv('TRUST_TUNNEL_PROXY', 'false')
    expect(readTrustTunnelProxy()).toBe(false)
    vi.stubEnv('TRUST_TUNNEL_PROXY', 'true')
    expect(readTrustTunnelProxy()).toBe(true)
  })

  it('其他值直接報錯，避免打錯字卻默默關閉', () => {
    vi.stubEnv('TRUST_TUNNEL_PROXY', 'yes')
    expect(() => readTrustTunnelProxy()).toThrow('TRUST_TUNNEL_PROXY')
  })
})

describe('readWebPort／readInternalApiOrigin', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('WEB_PORT 未設定時用 5173；不是 1–65535 的整數直接報錯', () => {
    vi.stubEnv('WEB_PORT', undefined)
    expect(readWebPort()).toBe(5173)
    vi.stubEnv('WEB_PORT', '5200')
    expect(readWebPort()).toBe(5200)
    for (const bad of ['0', '65536', '52.5', 'abc']) {
      vi.stubEnv('WEB_PORT', bad)
      expect(() => readWebPort()).toThrow('WEB_PORT')
    }
  })

  it('INTERNAL_API_ORIGIN 只取 origin；缺少或不是網址時直接報錯', () => {
    vi.stubEnv('INTERNAL_API_ORIGIN', 'http://127.0.0.1:3000/')
    expect(readInternalApiOrigin()).toBe('http://127.0.0.1:3000')
    vi.stubEnv('INTERNAL_API_ORIGIN', '')
    expect(() => readInternalApiOrigin()).toThrow('INTERNAL_API_ORIGIN')
    vi.stubEnv('INTERNAL_API_ORIGIN', 'not a url')
    expect(() => readInternalApiOrigin()).toThrow('不是有效網址')
  })

  it('INTERNAL_API_ORIGIN 少寫 http:// 或不是 http(s) 時直接報錯（不可回傳 "null" 讓代理靜默失敗）', () => {
    for (const bad of ['localhost:3000', 'ftp://127.0.0.1:3000']) {
      vi.stubEnv('INTERNAL_API_ORIGIN', bad)
      expect(() => readInternalApiOrigin()).toThrow('http:// 或 https://')
    }
    // 以數字開頭時 URL 本身就解析失敗，走「不是有效網址」
    vi.stubEnv('INTERNAL_API_ORIGIN', '127.0.0.1:3000')
    expect(() => readInternalApiOrigin()).toThrow('INTERNAL_API_ORIGIN')
    vi.stubEnv('INTERNAL_API_ORIGIN', 'https://api.internal:8443')
    expect(readInternalApiOrigin()).toBe('https://api.internal:8443')
  })
})

describe('securityHeaders', () => {
  it('禁止其他網站以 iframe 嵌入（只允許同源），並關閉內容類型猜測', () => {
    const headers = new Map<string, string>()
    const res = { setHeader: (name: string, value: string) => headers.set(name, value) }
    const next = vi.fn()
    securityHeaders()({} as IncomingMessage, res as never, next)
    expect(Object.fromEntries(headers)).toEqual({
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': "frame-ancestors 'self'",
      'X-Content-Type-Options': 'nosniff',
    })
    expect(next).toHaveBeenCalledTimes(1)
  })
})

/*
 * /api 與 /media 同源代理：以本機的假 API 與代理伺服器實際連線驗證（埠號由系統分配，不使用專案固定埠）。
 */
describe('createApiProxy', () => {
  interface Received {
    url: string
    headers: IncomingMessage['headers']
  }

  const received: Received[] = []
  let api: Server
  let apiOrigin = ''

  function listen(server: Server): Promise<string> {
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))
    })
  }

  function close(server: Server): Promise<void> {
    return new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  }

  /** 啟動套用代理的 web 伺服器；不屬於代理的路徑回 404（代表交給後面的頁面處理） */
  async function startProxy(target: string): Promise<{ origin: string; stop: () => Promise<void> }> {
    const proxy = createApiProxy(target)
    const web = createServer((req, res) => {
      void proxy(req as never, res as never, () => {
        res.writeHead(404, { 'Content-Type': 'text/plain' })
        res.end('page')
      })
    })
    const origin = await listen(web)
    return { origin, stop: () => close(web) }
  }

  beforeAll(async () => {
    api = createServer((req, res) => {
      received.push({ url: req.url ?? '', headers: req.headers })
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'nt_session=abc; HttpOnly; Path=/' })
      res.end(JSON.stringify({ data: { ok: true } }))
    })
    apiOrigin = await listen(api)
  })

  afterAll(async () => {
    await close(api)
  })

  afterEach(() => {
    received.length = 0
    vi.restoreAllMocks()
  })

  it('/api 與 /media 轉給 API：保留路徑、查詢字串、Cookie 與 Set-Cookie', async () => {
    const proxy = await startProxy(apiOrigin)
    try {
      const response = await fetch(`${proxy.origin}/api/v1/auth/me?x=1`, { headers: { cookie: 'nt_session=abc' } })
      expect(response.status).toBe(200)
      expect(response.headers.get('set-cookie')).toContain('nt_session=abc')
      await fetch(`${proxy.origin}/media/variants/a.webp`)
      expect(received.map((r) => r.url)).toEqual(['/api/v1/auth/me?x=1', '/media/variants/a.webp'])
      expect(received[0].headers.cookie).toBe('nt_session=abc')
    } finally {
      await proxy.stop()
    }
  })

  it('瀏覽器自帶的 X-Forwarded-For 被實際連線覆寫（避免偽造來源 IP 繞過限流）', async () => {
    const proxy = await startProxy(apiOrigin)
    try {
      await fetch(`${proxy.origin}/api/v1/auth/login`, { headers: { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' } })
      expect(received[0].headers['x-forwarded-for']).toBe('127.0.0.1')
      expect(received[0].headers['x-forwarded-proto']).toBe('http')
    } finally {
      await proxy.stop()
    }
  })

  it('重複使用到 API 的連線：不送 Connection: close，連續請求共用同一條連線', async () => {
    let connections = 0
    const connectionHeaders: (string | undefined)[] = []
    const countingApi = createServer((req, res) => {
      connectionHeaders.push(req.headers.connection)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"data":{}}')
    })
    countingApi.on('connection', () => {
      connections += 1
    })
    const countingOrigin = await listen(countingApi)
    const proxy = await startProxy(countingOrigin)
    try {
      for (let i = 0; i < 5; i += 1) {
        const response = await fetch(`${proxy.origin}/api/v1/slots?i=${i}`)
        expect(response.status).toBe(200)
        await response.arrayBuffer()
      }
      expect(connectionHeaders).toHaveLength(5)
      expect(connectionHeaders.every((value) => value !== 'close')).toBe(true)
      expect(connections).toBe(1)
    } finally {
      await proxy.stop()
      countingApi.closeAllConnections()
      await close(countingApi)
    }
  })

  it('其他路徑（包含 /apiary 這類前綴相似的路徑）不代理，交給頁面處理', async () => {
    const proxy = await startProxy(apiOrigin)
    try {
      expect((await fetch(`${proxy.origin}/apiary`)).status).toBe(404)
      expect((await fetch(`${proxy.origin}/admin`)).status).toBe(404)
      expect(received).toHaveLength(0)
    } finally {
      await proxy.stop()
    }
  })

  it('API 連不上時回 502 JSON（與 API 錯誤格式相同），沿用請求的 X-Request-Id', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    // 取得一個確定沒有服務在聽的埠
    const placeholder = createServer()
    const deadOrigin = await listen(placeholder)
    await close(placeholder)

    const proxy = await startProxy(deadOrigin)
    try {
      const response = await fetch(`${proxy.origin}/api/v1/public/site`, { headers: { 'x-request-id': 'req-502' } })
      expect(response.status).toBe(502)
      expect(response.headers.get('x-request-id')).toBe('req-502')
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toEqual({
        error: { code: 'API_UNAVAILABLE', message: '系統服務暫時無法連線，請稍後再試。', fieldErrors: {}, requestId: 'req-502' },
      })
    } finally {
      await proxy.stop()
    }
  })
})
