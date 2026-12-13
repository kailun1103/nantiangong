import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import type { Request, Response } from 'express'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { AppError } from '../../common/errors/app-error'
import { normalizeEmail } from '../../common/text/normalize-email'
import { AppConfig } from '../../config/app-config'
import { lockRowForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransaction } from '../../database/transactions'
import { AuditService } from '../audit/audit.service'
import { describeMailError } from '../mail/mail.service'
import { AccountMailService } from './account-mail.service'
import { AccountTokensService } from './account-tokens.service'
import { toAuthUserDto } from './auth.service'
import type { AcceptInviteDto, ChangePasswordDto, ResetPasswordDto, UpdateProfileDto } from './dto/account.dto'
import type { AuthUserDto } from './dto/auth.dto'
import { PasswordService } from './password.service'
import { checkNewPassword, DISPLAY_NAME_MAX_LENGTH, isDisplayNameLengthValid, normalizeDisplayName } from './password-policy'
import { SessionsService } from './sessions.service'
import { destroySession } from './session/session.middleware'

// 忘記密碼的固定回覆：帳號存在與否、寄信成功與否都相同
export const FORGOT_PASSWORD_MESSAGE = '若此電子郵件屬於有效的後台帳號，我們會寄出重設密碼連結，請在 30 分鐘內使用。'

// 本人帳號功能：忘記／重設密碼、接受邀請、變更密碼、修改顯示名稱
@Injectable()
export class AccountService implements OnModuleDestroy {
  private readonly logger = new Logger(AccountService.name)
  // 忘記密碼的背景工作；關閉程序前等待完成
  private readonly background = new Set<Promise<void>>()

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly tokens: AccountTokensService,
    private readonly accountMail: AccountMailService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
  ) {}

  // 忘記密碼：立即以中性訊息回覆；查帳號、發憑證與寄信在背景執行，回應時間不因帳號是否存在而不同。
  // 寄信失敗只記伺服器紀錄（不含 email、連結或 token），使用者可再次申請
  requestPasswordReset(email: string, requestId: string): void {
    const task = this.processPasswordReset(normalizeEmail(email), requestId).catch((error: unknown) => {
      this.logger.error(`忘記密碼處理失敗：requestId=${requestId} reason=${describeError(error)}`)
    })
    this.background.add(task)
    void task.finally(() => this.background.delete(task))
  }

  // 等待背景工作完成（關閉程序與測試使用）
  async whenIdle(): Promise<void> {
    while (this.background.size > 0) {
      await Promise.allSettled([...this.background])
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.whenIdle()
  }

  private async processPasswordReset(email: string, requestId: string): Promise<void> {
    const user = await this.prisma.adminUser.findUnique({
      where: { emailNormalized: email },
      select: { id: true, emailNormalized: true, displayName: true, status: true, passwordHash: true },
    })
    // 邀請中（尚未設定密碼）或停用的帳號不寄重設信
    if (user === null || user.status !== 'ACTIVE' || user.passwordHash === null) return

    const issued = await runInTransaction(this.prisma, async (tx) => {
      const token = await this.tokens.issue(tx, { userId: user.id, purpose: 'PASSWORD_RESET', createdById: null })
      await this.audit.record(
        {
          actorId: null,
          resourceType: 'admin_user',
          resourceId: user.id,
          action: 'auth.password_reset_requested',
          requestId,
        },
        tx,
      )
      return token
    })

    try {
      await this.accountMail.sendPasswordReset(issued, { email: user.emailNormalized, displayName: user.displayName })
    } catch (error) {
      if (!(error instanceof AppError && error.code === 'MAIL_DELIVERY_FAILED')) throw error
      this.logger.warn(`重設密碼信寄送失敗：userId=${user.id} requestId=${requestId}；使用者可稍後再次申請`)
      await this.audit.record({
        actorId: null,
        resourceType: 'admin_user',
        resourceId: user.id,
        action: 'auth.password_reset_mail_failed',
        changes: { reason: describeError(error) },
        requestId,
      })
    }
  }

  // 以重設連結設定新密碼：憑證單次使用；成功後撤銷所有登入，需重新登入
  async resetPassword(dto: ResetPasswordDto, requestId: string): Promise<void> {
    const record = await this.tokens.findValid(dto.token, 'PASSWORD_RESET')
    if (record === null) throw new AppError('TOKEN_INVALID')
    const user = await this.prisma.adminUser.findUnique({
      where: { id: record.userId },
      select: { id: true, emailNormalized: true, status: true },
    })
    if (user === null || user.status !== 'ACTIVE') throw new AppError('TOKEN_INVALID')
    this.assertNewPassword(dto.newPassword, user.emailNormalized)
    const passwordHash = await this.passwords.hash(dto.newPassword)

    await runInTransaction(this.prisma, async (tx) => {
      await lockRowForUpdate(tx, 'admin_users', user.id)
      if (!(await this.tokens.consume(tx, record.id))) throw new AppError('TOKEN_INVALID')
      const current = await tx.adminUser.findUnique({ where: { id: user.id }, select: { status: true } })
      if (current?.status !== 'ACTIVE') throw new AppError('TOKEN_INVALID')
      await tx.adminUser.update({ where: { id: user.id }, data: { passwordHash } })
      await this.sessions.revokeAllForUser(user.id, tx)
      await this.tokens.revokeActive(tx, user.id, ['PASSWORD_RESET'])
      await this.audit.record(
        { actorId: user.id, resourceType: 'admin_user', resourceId: user.id, action: 'auth.password_reset', requestId },
        tx,
      )
    })
  }

  // 接受邀請：設定初始密碼後帳號改為 ACTIVE；之後以 email 與新密碼登入
  async acceptInvite(dto: AcceptInviteDto, requestId: string): Promise<void> {
    const record = await this.tokens.findValid(dto.token, 'INVITE')
    if (record === null) throw new AppError('TOKEN_INVALID')
    const user = await this.prisma.adminUser.findUnique({
      where: { id: record.userId },
      select: { id: true, emailNormalized: true, status: true },
    })
    if (user === null || user.status !== 'INVITED') throw new AppError('TOKEN_INVALID')
    this.assertNewPassword(dto.newPassword, user.emailNormalized)
    const passwordHash = await this.passwords.hash(dto.newPassword)

    await runInTransaction(this.prisma, async (tx) => {
      await lockRowForUpdate(tx, 'admin_users', user.id)
      if (!(await this.tokens.consume(tx, record.id))) throw new AppError('TOKEN_INVALID')
      const current = await tx.adminUser.findUnique({ where: { id: user.id }, select: { status: true } })
      if (current?.status !== 'INVITED') throw new AppError('TOKEN_INVALID')
      await tx.adminUser.update({ where: { id: user.id }, data: { passwordHash, status: 'ACTIVE' } })
      await this.tokens.revokeActive(tx, user.id, ['INVITE'])
      await this.audit.record(
        {
          actorId: user.id,
          resourceType: 'admin_user',
          resourceId: user.id,
          action: 'auth.invite_accepted',
          changes: { status: { from: 'INVITED', to: 'ACTIVE' } },
          requestId,
        },
        tx,
      )
    })
  }

  // 本人變更密碼：驗證目前密碼；成功後撤銷所有登入（含目前這個），需重新登入
  async changePassword(
    user: AuthenticatedUser,
    dto: ChangePasswordDto,
    request: Request,
    response: Response,
    requestId: string,
  ): Promise<void> {
    const record = await this.prisma.adminUser.findUnique({
      where: { id: user.id },
      select: { passwordHash: true, emailNormalized: true },
    })
    if (record?.passwordHash == null) throw new AppError('UNAUTHENTICATED')
    // 目前密碼錯誤回 400 欄位錯誤（不是 401），避免被前端當成登入失效
    if (!(await this.passwords.verify(record.passwordHash, dto.currentPassword))) {
      throw AppError.validation({ currentPassword: ['目前密碼不正確'] })
    }
    if (dto.newPassword === dto.currentPassword) {
      throw AppError.validation({ newPassword: ['新密碼不可與目前密碼相同'] })
    }
    this.assertNewPassword(dto.newPassword, record.emailNormalized)
    const passwordHash = await this.passwords.hash(dto.newPassword)

    await runInTransaction(this.prisma, async (tx) => {
      await tx.adminUser.update({ where: { id: user.id }, data: { passwordHash } })
      await this.sessions.revokeAllForUser(user.id, tx)
      await this.tokens.revokeActive(tx, user.id, ['PASSWORD_RESET'])
      await this.audit.record(
        { actorId: user.id, resourceType: 'admin_user', resourceId: user.id, action: 'auth.password_changed', requestId },
        tx,
      )
    })
    await destroySession(request, response, this.config)
  }

  // 本人修改顯示名稱（字數規則與邀請、主管編輯、bootstrap 相同，見 normalizeDisplayName）
  async updateProfile(user: AuthenticatedUser, dto: UpdateProfileDto, requestId: string): Promise<AuthUserDto> {
    const displayName = normalizeDisplayName(dto.displayName)
    if (!isDisplayNameLengthValid(displayName)) {
      throw AppError.validation({ displayName: [`顯示名稱需為 1–${DISPLAY_NAME_MAX_LENGTH} 字`] })
    }
    if (displayName === user.displayName) return toAuthUserDto(user)

    await runInTransaction(this.prisma, async (tx) => {
      await tx.adminUser.update({ where: { id: user.id }, data: { displayName } })
      await this.audit.record(
        {
          actorId: user.id,
          resourceType: 'admin_user',
          resourceId: user.id,
          action: 'admin_user.profile_updated',
          changes: { displayName: { from: user.displayName, to: displayName } },
          requestId,
        },
        tx,
      )
    })
    return toAuthUserDto({ ...user, displayName })
  }

  private assertNewPassword(password: string, email: string): void {
    const problem = checkNewPassword(password, { email })
    if (problem !== undefined) throw AppError.validation({ newPassword: [problem] })
  }
}

function describeError(error: unknown): string {
  if (error instanceof AppError) return error.code
  return describeMailError(error)
}
