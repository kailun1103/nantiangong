import { Injectable } from '@nestjs/common'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { AppError } from '../../common/errors/app-error'
import { toSkipTake } from '../../common/http/pagination.dto'
import { normalizeEmail } from '../../common/text/normalize-email'
import { maskEmail } from '../../common/text/mask-email'
import { isUniqueViolation } from '../../database/database-errors'
import { lockRowForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransaction, type TransactionClient } from '../../database/transactions'
import type { Prisma } from '../../generated/prisma/client'
import type { AdminRole, AdminStatus } from '../../generated/prisma/enums'
import { AuditService } from '../audit/audit.service'
import { AccountMailService } from '../auth/account-mail.service'
import { AccountTokensService, type IssuedToken } from '../auth/account-tokens.service'
import { normalizeDisplayName } from '../auth/password-policy'
import { SessionsService } from '../auth/sessions.service'
import type {
  AdminUserDto,
  AdminUserListQueryDto,
  AdminUserSortKey,
  InviteAdminUserDto,
  UpdateAdminUserDto,
} from './dto/admin-users.dto'
import { countOtherActiveSupervisors, lockSupervisorsAnd } from './supervisor-guard'

// 邀請／重送信件寄送失敗時的訊息：資料已保存，可在列表重新寄送
const INVITE_MAIL_FAILED_MESSAGE = '帳號資料已儲存，但邀請信寄送失敗。請確認郵件設定後，在帳號列表按「重新寄送邀請」。'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// 列表與單筆回應共用的查詢欄位：含目前有效（未使用、未撤銷）的最新邀請
const USER_SELECT = {
  id: true,
  emailNormalized: true,
  displayName: true,
  role: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  authTokens: {
    where: { purpose: 'INVITE', usedAt: null, revokedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { createdAt: true, expiresAt: true, deliveryStatus: true, deliveryAttemptedAt: true },
  },
} satisfies Prisma.AdminUserSelect

type UserRow = Prisma.AdminUserGetPayload<{ select: typeof USER_SELECT }>

// 管理員（SUPERVISOR）的帳號管理：列表、邀請、重送邀請、修改顯示名稱／角色／狀態、撤銷登入；全部寫入稽核
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly tokens: AccountTokensService,
    private readonly accountMail: AccountMailService,
    private readonly audit: AuditService,
  ) {}

  async list(query: AdminUserListQueryDto): Promise<{ items: AdminUserDto[]; total: number }> {
    const where: Prisma.AdminUserWhereInput = {
      ...(query.role === undefined ? {} : { role: query.role }),
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(query.q === undefined
        ? {}
        : {
            OR: [
              { displayName: { contains: query.q, mode: 'insensitive' } },
              { emailNormalized: { contains: normalizeEmail(query.q) } },
            ],
          }),
    }
    const direction = query.order ?? (query.sort === undefined ? 'desc' : 'asc')
    const [rows, total] = await Promise.all([
      this.prisma.adminUser.findMany({
        where,
        select: USER_SELECT,
        orderBy: [orderByFor(query.sort ?? 'createdAt', direction), { id: 'asc' }],
        ...toSkipTake(query),
      }),
      this.prisma.adminUser.count({ where }),
    ])
    const now = new Date()
    return { items: rows.map((row) => toAdminUserDto(row, now)), total }
  }

  async get(id: string): Promise<AdminUserDto> {
    const row = await this.prisma.adminUser.findUnique({ where: { id: parseUserId(id) }, select: USER_SELECT })
    if (row === null) throw notFound()
    return toAdminUserDto(row, new Date())
  }

  // 邀請：建立 INVITED 帳號與 24 小時邀請憑證（同一交易），提交後才寄信；寄信失敗回 MAIL_DELIVERY_FAILED
  async invite(actor: AuthenticatedUser, dto: InviteAdminUserDto, requestId: string): Promise<AdminUserDto> {
    const email = normalizeEmail(dto.email)
    const displayName = normalizeDisplayName(dto.displayName)
    // 後台只有一種身分「管理員」：未指定時一律是 SUPERVISOR（仍接受明確指定，維持 API 相容）
    const role: AdminRole = dto.role ?? 'SUPERVISOR'
    if (displayName === '') throw AppError.validation({ displayName: ['請輸入顯示名稱'] })

    let created: { userId: string; issued: IssuedToken }
    try {
      created = await runInTransaction(this.prisma, async (tx) => {
        const existing = await tx.adminUser.findUnique({ where: { emailNormalized: email }, select: { status: true } })
        if (existing !== null) throw emailTaken(existing.status)
        const user = await tx.adminUser.create({
          data: { emailNormalized: email, displayName, role, status: 'INVITED' },
          select: { id: true },
        })
        const issued = await this.tokens.issue(tx, { userId: user.id, purpose: 'INVITE', createdById: actor.id })
        await this.audit.record(
          {
            actorId: actor.id,
            resourceType: 'admin_user',
            resourceId: user.id,
            action: 'admin_user.invited',
            // 帳號本身已保存 email；稽核只留遮蔽後的值
            changes: { email: { from: null, to: maskEmail(email) }, displayName: { from: null, to: displayName }, role: { from: null, to: role } },
            requestId,
          },
          tx,
        )
        return { userId: user.id, issued }
      })
    } catch (error) {
      // 兩位主管同時邀請同一 email：唯一限制擋下其中一筆
      if (isUniqueViolation(error)) throw emailTaken('INVITED')
      throw error
    }

    await this.deliverInvite(actor, created.userId, created.issued, requestId)
    return this.get(created.userId)
  }

  // 重送邀請：撤銷舊連結、發新的 24 小時連結並寄出；只適用 INVITED 帳號
  async resendInvite(actor: AuthenticatedUser, id: string, requestId: string): Promise<AdminUserDto> {
    const userId = parseUserId(id)
    const issued = await runInTransaction(this.prisma, async (tx) => {
      if (!(await lockRowForUpdate(tx, 'admin_users', userId))) throw notFound()
      const user = await tx.adminUser.findUniqueOrThrow({ where: { id: userId }, select: { status: true } })
      if (user.status !== 'INVITED') {
        throw new AppError('INVALID_TRANSITION', '只有「邀請中」的帳號可以重新寄送邀請')
      }
      const token = await this.tokens.issue(tx, { userId, purpose: 'INVITE', createdById: actor.id })
      await this.audit.record(
        { actorId: actor.id, resourceType: 'admin_user', resourceId: userId, action: 'admin_user.invite_resent', requestId },
        tx,
      )
      return token
    })

    await this.deliverInvite(actor, userId, issued, requestId)
    return this.get(userId)
  }

  // 修改顯示名稱、角色、狀態。角色或狀態變更會遞增 auth_version 立即撤銷該帳號的登入；
  // 交易內鎖定所有啟用中主管與目標帳號，保證至少保留一位 ACTIVE SUPERVISOR
  async update(actor: AuthenticatedUser, id: string, dto: UpdateAdminUserDto, requestId: string): Promise<AdminUserDto> {
    const userId = parseUserId(id)
    if (dto.displayName === undefined && dto.role === undefined && dto.status === undefined) {
      throw AppError.validation({}, '請至少修改一個欄位')
    }
    const displayName = dto.displayName === undefined ? undefined : normalizeDisplayName(dto.displayName)
    if (displayName === '') throw AppError.validation({ displayName: ['請輸入顯示名稱'] })

    await runInTransaction(this.prisma, async (tx) => {
      const locked = await lockSupervisorsAnd(tx, [userId, actor.id])
      // 操作者可能在等待鎖時已被其他主管降級或停用
      const actorRow = locked.get(actor.id)
      if (actorRow === undefined || actorRow.role !== 'SUPERVISOR' || actorRow.status !== 'ACTIVE') {
        throw new AppError('FORBIDDEN', '您的帳號權限已變更，請重新登入後再試')
      }
      if (!locked.has(userId)) throw notFound()

      const current = await tx.adminUser.findUniqueOrThrow({
        where: { id: userId },
        select: { displayName: true, role: true, status: true, passwordHash: true },
      })
      const nextRole = dto.role ?? current.role
      const nextStatus = resolveNextStatus(current.status, dto.status, current.passwordHash !== null)
      const nextDisplayName = displayName ?? current.displayName

      const wasActiveSupervisor = current.role === 'SUPERVISOR' && current.status === 'ACTIVE'
      const staysActiveSupervisor = nextRole === 'SUPERVISOR' && nextStatus === 'ACTIVE'
      if (wasActiveSupervisor && !staysActiveSupervisor && (await countOtherActiveSupervisors(tx, userId)) === 0) {
        throw new AppError('LAST_SUPERVISOR', '必須至少保留一位啟用中的管理員，請先讓其他管理員完成啟用後再變更此帳號')
      }

      const roleChanged = nextRole !== current.role
      const statusChanged = nextStatus !== current.status
      const nameChanged = nextDisplayName !== current.displayName
      if (!roleChanged && !statusChanged && !nameChanged) return

      await tx.adminUser.update({
        where: { id: userId },
        data: { role: nextRole, status: nextStatus, displayName: nextDisplayName },
      })
      if (roleChanged || statusChanged) await this.sessions.revokeAllForUser(userId, tx)
      if (statusChanged && nextStatus === 'DISABLED') {
        await this.tokens.revokeActive(tx, userId, ['INVITE', 'PASSWORD_RESET'])
      }
      await this.recordUpdateAudit(tx, actor.id, userId, requestId, {
        displayName: nameChanged ? { from: current.displayName, to: nextDisplayName } : undefined,
        role: roleChanged ? { from: current.role, to: nextRole } : undefined,
        status: statusChanged ? { from: current.status, to: nextStatus } : undefined,
      })
    })
    return this.get(userId)
  }

  // 撤銷該帳號所有登入（遞增 auth_version 並刪除 session）
  async revokeSessions(actor: AuthenticatedUser, id: string, requestId: string): Promise<void> {
    const userId = parseUserId(id)
    await runInTransaction(this.prisma, async (tx) => {
      if (!(await lockRowForUpdate(tx, 'admin_users', userId))) throw notFound()
      await this.sessions.revokeAllForUser(userId, tx)
      await this.audit.record(
        { actorId: actor.id, resourceType: 'admin_user', resourceId: userId, action: 'admin_user.sessions_revoked', requestId },
        tx,
      )
    })
  }

  // 寄出邀請（交易外）並記錄結果；失敗時拋出 MAIL_DELIVERY_FAILED，列表會顯示寄送失敗與重送按鈕
  private async deliverInvite(actor: AuthenticatedUser, userId: string, issued: IssuedToken, requestId: string): Promise<void> {
    const user = await this.prisma.adminUser.findUniqueOrThrow({
      where: { id: userId },
      select: { emailNormalized: true, displayName: true, role: true },
    })
    try {
      await this.accountMail.sendInvite(issued, {
        email: user.emailNormalized,
        displayName: user.displayName,
        role: user.role,
        inviterName: actor.displayName,
      })
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'MAIL_DELIVERY_FAILED')) throw error
      await this.audit.record({
        actorId: actor.id,
        resourceType: 'admin_user',
        resourceId: userId,
        action: 'admin_user.invite_mail_failed',
        requestId,
      })
      throw new AppError('MAIL_DELIVERY_FAILED', { message: INVITE_MAIL_FAILED_MESSAGE, cause: error })
    }
    await this.audit.record({
      actorId: actor.id,
      resourceType: 'admin_user',
      resourceId: userId,
      action: 'admin_user.invite_mail_sent',
      requestId,
    })
  }

  // 依變更種類分別記錄，操作紀錄頁可依 action 分類
  private async recordUpdateAudit(
    tx: TransactionClient,
    actorId: string,
    userId: string,
    requestId: string,
    changes: {
      displayName?: { from: string; to: string }
      role?: { from: AdminRole; to: AdminRole }
      status?: { from: AdminStatus; to: AdminStatus }
    },
  ): Promise<void> {
    const base = { actorId, resourceType: 'admin_user', resourceId: userId, requestId }
    if (changes.displayName !== undefined) {
      await this.audit.record({ ...base, action: 'admin_user.display_name_changed', changes: { displayName: changes.displayName } }, tx)
    }
    if (changes.role !== undefined) {
      await this.audit.record({ ...base, action: 'admin_user.role_changed', changes: { role: changes.role } }, tx)
    }
    if (changes.status !== undefined) {
      const action = changes.status.to === 'DISABLED' ? 'admin_user.disabled' : 'admin_user.enabled'
      await this.audit.record({ ...base, action, changes: { status: changes.status } }, tx)
    }
  }
}

// 狀態轉換：停用（ACTIVE／INVITED → DISABLED）；重新啟用（DISABLED → ACTIVE，尚未設定密碼者回到 INVITED）
function resolveNextStatus(current: AdminStatus, requested: 'ACTIVE' | 'DISABLED' | undefined, hasPassword: boolean): AdminStatus {
  if (requested === undefined || requested === current) return current
  if (requested === 'DISABLED') return 'DISABLED'
  if (current === 'INVITED') {
    throw new AppError('INVALID_TRANSITION', '邀請中的帳號需由本人開啟邀請連結設定密碼後才會啟用')
  }
  return hasPassword ? 'ACTIVE' : 'INVITED'
}

export function toAdminUserDto(row: UserRow, now: Date): AdminUserDto {
  const invite = row.status === 'INVITED' ? row.authTokens[0] : undefined
  return {
    id: row.id,
    email: row.emailNormalized,
    displayName: row.displayName,
    role: row.role,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    invitation:
      invite === undefined
        ? null
        : {
            createdAt: invite.createdAt.toISOString(),
            expiresAt: invite.expiresAt.toISOString(),
            expired: invite.expiresAt.getTime() <= now.getTime(),
            deliveryStatus: invite.deliveryStatus,
            deliveryAttemptedAt: invite.deliveryAttemptedAt?.toISOString() ?? null,
          },
  }
}

function orderByFor(sort: AdminUserSortKey, direction: 'asc' | 'desc'): Prisma.AdminUserOrderByWithRelationInput {
  switch (sort) {
    case 'email':
      return { emailNormalized: direction }
    case 'displayName':
      return { displayName: direction }
    case 'updatedAt':
      return { updatedAt: direction }
    case 'createdAt':
      return { createdAt: direction }
  }
}

// 非 UUID 的 id 直接視為找不到，不送進資料庫
function parseUserId(id: string): string {
  if (!UUID_PATTERN.test(id)) throw notFound()
  return id.toLowerCase()
}

function notFound(): AppError {
  return new AppError('NOT_FOUND', '找不到此帳號')
}

function emailTaken(status: AdminStatus): AppError {
  const hint = status === 'INVITED' ? '（邀請中，可在列表重新寄送邀請）' : status === 'DISABLED' ? '（已停用，可重新啟用）' : ''
  return new AppError('CONFLICT', {
    message: `此電子郵件已有帳號${hint}`,
    fieldErrors: { email: [`此電子郵件已有帳號${hint}`] },
  })
}
