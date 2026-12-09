import { randomUUID } from 'node:crypto'
import { normalizeEmail } from '../../src/common/text/normalize-email'
import type { PrismaService } from '../../src/database/prisma.service'
import type { AdminRole, AdminStatus } from '../../src/generated/prisma/enums'
import { PasswordService } from '../../src/modules/auth/password.service'

export const DEFAULT_TEST_PASSWORD = 'correct horse battery staple'

export interface CreateAdminUserOptions {
  email?: string
  displayName?: string
  role?: AdminRole
  status?: AdminStatus
  // 傳 null 建立沒有密碼的帳號（例如 INVITED）
  password?: string | null
}

export interface CreatedAdminUser {
  id: string
  email: string
  displayName: string
  role: AdminRole
  status: AdminStatus
  password: string | null
  authVersion: number
}

const passwords = new PasswordService()

// 直接寫入測試資料庫建立管理員；預設 ACTIVE ADMIN、隨機 email、DEFAULT_TEST_PASSWORD
export async function createAdminUser(
  prisma: PrismaService,
  options: CreateAdminUserOptions = {},
): Promise<CreatedAdminUser> {
  const email = normalizeEmail(options.email ?? `admin-${randomUUID()}@example.test`)
  const password = options.password === undefined ? DEFAULT_TEST_PASSWORD : options.password
  const user = await prisma.adminUser.create({
    data: {
      emailNormalized: email,
      displayName: options.displayName ?? '測試管理員',
      role: options.role ?? 'ADMIN',
      status: options.status ?? 'ACTIVE',
      passwordHash: password === null ? null : await passwords.hash(password),
    },
  })
  return {
    id: user.id,
    email: user.emailNormalized,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    password,
    authVersion: user.authVersion,
  }
}
