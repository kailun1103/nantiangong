import type { IncomingMessage } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readTrustTunnelProxy, resolveForwardedValues } from './server-support.ts'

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
