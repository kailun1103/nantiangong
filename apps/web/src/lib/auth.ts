import type { ApiSchemas } from '@nantiangong/contracts'

/** 後台角色；權限由 API 每次檢查，前端只用來決定顯示內容 */
export type AdminRole = ApiSchemas['AdminRole']

/**
 * 畫面上只有一種身分「管理員」（內部值 SUPERVISOR）。
 * ADMIN 是舊的「一般管理員」，不再提供選擇；資料裡若還有，照實標示並可改為管理員。
 */
export const ROLE_LABELS: Record<AdminRole, string> = {
  ADMIN: '一般管理員（不能發布）',
  SUPERVISOR: '管理員',
}

/** 目前登入的帳號（GET /api/v1/auth/me 的 data） */
export type CurrentAdmin = ApiSchemas['AuthUserDto']

export const LOGIN_PATH = '/admin/login'

/**
 * 登入頁上方的提示原因：
 * - expired：登入已過期或被撤銷；
 * - password-changed／password-reset：密碼已變更，需以新密碼登入；
 * - invite-accepted：已接受邀請設定密碼。
 */
export type LoginReason = 'expired' | 'password-changed' | 'password-reset' | 'invite-accepted'

const LOGIN_REASONS: readonly LoginReason[] = ['expired', 'password-changed', 'password-reset', 'invite-accepted']

export function parseLoginReason(value: string | null): LoginReason | null {
  return LOGIN_REASONS.find((reason) => reason === value) ?? null
}

/** 只接受站內後台路徑作為登入後的返回位置，避免被帶到外部網址 */
export function safeAdminNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/admin') || next.startsWith('//')) return '/admin'
  if (next === LOGIN_PATH || next.startsWith(`${LOGIN_PATH}?`)) return '/admin'
  return next
}

/** 組登入頁網址；reason 決定登入頁的提示（例如 expired 顯示「登入已過期」） */
export function buildLoginPath(next?: string, reason?: LoginReason): string {
  const params = new URLSearchParams()
  if (next && next !== '/admin') params.set('next', safeAdminNext(next))
  if (reason) params.set('reason', reason)
  const query = params.toString()
  return query ? `${LOGIN_PATH}?${query}` : LOGIN_PATH
}
