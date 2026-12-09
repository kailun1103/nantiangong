import { describe, expect, it } from 'vitest'
import { generateSecureToken, sha256Hex, timingSafeEqualString } from './tokens'

describe('tokens', () => {
  it('產生 base64url 亂數 token，每次不同', () => {
    const a = generateSecureToken()
    const b = generateSecureToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(a).not.toBe(b)
    expect(() => generateSecureToken(8)).toThrow(RangeError)
  })

  it('SHA-256 hex', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('固定時間比較', () => {
    expect(timingSafeEqualString('token-value', 'token-value')).toBe(true)
    expect(timingSafeEqualString('token-value', 'token-valuX')).toBe(false)
    expect(timingSafeEqualString('short', 'much-longer-value')).toBe(false)
    expect(timingSafeEqualString('', '')).toBe(true)
  })
})
