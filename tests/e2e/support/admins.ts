import { argon2id, hash } from 'argon2'
import type { Credentials } from './auth.ts'
import type { E2EDatabase } from './db.ts'

/*
 * 直接在 E2E 資料庫建立管理員（略過邀請流程），讓測試從指定角色／狀態開始。
 * 要驗證邀請本身的測試（A01、A03）請走 UI／API，不要用這裡。
 */

export type AdminRole = 'ADMIN' | 'SUPERVISOR'
export type AdminStatus = 'INVITED' | 'ACTIVE' | 'DISABLED'

/** 測試帳號預設密碼；只存在 E2E 資料庫 */
export const DEFAULT_ADMIN_PASSWORD = 'E2E-nantiangong-password-2026'

export interface CreateAdminOptions {
  email: string
  displayName: string
  /** 預設 ADMIN */
  role?: AdminRole
  /** 預設 ACTIVE */
  status?: AdminStatus
  /** 預設 DEFAULT_ADMIN_PASSWORD；INVITED 預設為 null（尚未設定密碼） */
  password?: string | null
}

export interface E2EAdmin {
  id: string
  /** 已正規化（trim＋小寫） */
  email: string
  displayName: string
  role: AdminRole
  status: AdminStatus
  authVersion: number
  /** 明文密碼，只給測試登入使用；INVITED 帳號為 null */
  password: string | null
}

interface AdminRow {
  id: string
  auth_version: number
}

// 同一密碼的 Argon2id hash 在 worker 內重用，避免每個測試都花 hash 時間
const hashCache = new Map<string, Promise<string>>()

function hashPassword(password: string): Promise<string> {
  let cachedHash = hashCache.get(password)
  if (cachedHash === undefined) {
    cachedHash = hash(password, { type: argon2id })
    hashCache.set(password, cachedHash)
  }
  return cachedHash
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export async function createAdminUser(db: E2EDatabase, options: CreateAdminOptions): Promise<E2EAdmin> {
  const role = options.role ?? 'ADMIN'
  const status = options.status ?? 'ACTIVE'
  const password = options.password !== undefined ? options.password : status === 'INVITED' ? null : DEFAULT_ADMIN_PASSWORD
  const email = normalizeEmail(options.email)
  const passwordHash = password === null ? null : await hashPassword(password)

  const row = await db.one<AdminRow>(
    `insert into admin_users (email_normalized, display_name, password_hash, role, status)
     values ($1, $2, $3, $4::admin_role, $5::admin_status)
     returning id, auth_version`,
    [email, options.displayName, passwordHash, role, status],
  )
  return { id: row.id, email, displayName: options.displayName, role, status, authVersion: row.auth_version, password }
}

/** 斷言用：依 email 讀取管理員目前狀態 */
export async function findAdminByEmail(
  db: E2EDatabase,
  email: string,
): Promise<{ id: string; role: AdminRole; status: AdminStatus; authVersion: number; hasPassword: boolean } | undefined> {
  const row = await db.maybeOne<{ id: string; role: AdminRole; status: AdminStatus; auth_version: number; has_password: boolean }>(
    `select id, role::text as role, status::text as status, auth_version, password_hash is not null as has_password
     from admin_users where email_normalized = $1`,
    [normalizeEmail(email)],
  )
  return row && { id: row.id, role: row.role, status: row.status, authVersion: row.auth_version, hasPassword: row.has_password }
}

/** 登入用帳密；INVITED（尚未設定密碼）的帳號直接拋錯 */
export function credentialsOf(admin: E2EAdmin): Credentials {
  if (admin.password === null) throw new Error(`${admin.email} 尚未設定密碼，無法登入`)
  return { email: admin.email, password: admin.password }
}
