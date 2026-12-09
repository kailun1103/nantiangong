import { describe, expect, it } from 'vitest'
import { buildLoginPath, parseLoginReason, safeAdminNext } from './auth'

describe('登入導向', () => {
  it('safeAdminNext 只接受站內後台路徑', () => {
    expect(safeAdminNext('/admin/users?page=2')).toBe('/admin/users?page=2')
    expect(safeAdminNext('https://evil.example/admin')).toBe('/admin')
    expect(safeAdminNext('//evil.example/admin')).toBe('/admin')
    expect(safeAdminNext('/about')).toBe('/admin')
    expect(safeAdminNext('/admin/login?next=/admin')).toBe('/admin')
    expect(safeAdminNext(null)).toBe('/admin')
  })

  it('buildLoginPath 帶 next 與原因', () => {
    expect(buildLoginPath('/admin/users', 'expired')).toBe('/admin/login?next=%2Fadmin%2Fusers&reason=expired')
    expect(buildLoginPath(undefined, 'password-changed')).toBe('/admin/login?reason=password-changed')
    expect(buildLoginPath('/admin')).toBe('/admin/login')
  })

  it('parseLoginReason 只認得已知原因', () => {
    expect(parseLoginReason('invite-accepted')).toBe('invite-accepted')
    expect(parseLoginReason('<script>')).toBeNull()
    expect(parseLoginReason(null)).toBeNull()
  })
})
