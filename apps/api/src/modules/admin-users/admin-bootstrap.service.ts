import { Injectable } from '@nestjs/common'
import { isEmail } from 'class-validator'
import { AppError } from '../../common/errors/app-error'
import { normalizeEmail } from '../../common/text/normalize-email'
import { PrismaService } from '../../database/prisma.service'
import { runInTransaction } from '../../database/transactions'
import { AuditService } from '../audit/audit.service'
import { PasswordService } from '../auth/password.service'
import { checkNewPassword, DISPLAY_NAME_MAX_LENGTH, isDisplayNameLengthValid, normalizeDisplayName } from '../auth/password-policy'

export interface BootstrapInput {
  email: string
  displayName: string
  password: string
}

export interface BootstrapResult {
  id: string
  email: string
  displayName: string
}

// bootstrap 之間互斥的 advisory lock 鍵（任意固定值）
const BOOTSTRAP_LOCK_KEY = 74_210_301

// 建立第一位管理員（npm run admin:bootstrap）。沒有預設帳密；已有啟用中的管理員（SUPERVISOR）時拒絕執行
@Injectable()
export class AdminBootstrapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  // 輸入檢查；回傳欄位 → 訊息（空物件代表通過）
  validate(input: BootstrapInput): Record<string, string> {
    const problems: Record<string, string> = {}
    const email = input.email.trim()
    if (email.length === 0 || email.length > 254 || !isEmail(email)) problems.email = '電子郵件格式不正確'
    const displayName = normalizeDisplayName(input.displayName)
    if (!isDisplayNameLengthValid(displayName)) {
      problems.displayName = `顯示名稱需為 1–${DISPLAY_NAME_MAX_LENGTH} 字`
    }
    const passwordProblem = checkNewPassword(input.password, { email })
    if (passwordProblem !== undefined) problems.password = passwordProblem
    return problems
  }

  async hasActiveSupervisor(): Promise<boolean> {
    return (await this.prisma.adminUser.count({ where: { role: 'SUPERVISOR', status: 'ACTIVE' } })) > 0
  }

  async bootstrap(input: BootstrapInput): Promise<BootstrapResult> {
    const problems = this.validate(input)
    if (Object.keys(problems).length > 0) {
      throw AppError.validation(Object.fromEntries(Object.entries(problems).map(([field, message]) => [field, [message]])))
    }
    const email = normalizeEmail(input.email)
    const displayName = normalizeDisplayName(input.displayName)
    const passwordHash = await this.passwords.hash(input.password)

    return runInTransaction(this.prisma, async (tx) => {
      // 兩個 bootstrap 同時執行時只有一個能建立
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_KEY})`
      const supervisors = await tx.adminUser.count({ where: { role: 'SUPERVISOR', status: 'ACTIVE' } })
      if (supervisors > 0) {
        throw new AppError('CONFLICT', '已有啟用中的管理員帳號，不能再執行 bootstrap；請由現有的管理員在後台邀請新帳號')
      }
      const existing = await tx.adminUser.findUnique({ where: { emailNormalized: email }, select: { id: true } })
      if (existing !== null) throw new AppError('CONFLICT', '此電子郵件已有帳號，請改用其他電子郵件')

      const user = await tx.adminUser.create({
        data: { emailNormalized: email, displayName, passwordHash, role: 'SUPERVISOR', status: 'ACTIVE' },
        select: { id: true, emailNormalized: true, displayName: true },
      })
      await this.audit.record(
        {
          actorId: user.id,
          resourceType: 'admin_user',
          resourceId: user.id,
          action: 'admin_user.bootstrapped',
          changes: { role: { from: null, to: 'SUPERVISOR' }, status: { from: null, to: 'ACTIVE' } },
        },
        tx,
      )
      return { id: user.id, email: user.emailNormalized, displayName: user.displayName }
    })
  }
}
