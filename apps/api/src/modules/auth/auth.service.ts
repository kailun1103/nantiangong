import { Injectable } from '@nestjs/common'
import type { Request, Response } from 'express'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { AppError } from '../../common/errors/app-error'
import { getRequestId } from '../../common/http/request-id'
import { generateSecureToken } from '../../common/security/tokens'
import { normalizeEmail } from '../../common/text/normalize-email'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../database/prisma.service'
import { runInTransaction } from '../../database/transactions'
import { AuditService } from '../audit/audit.service'
import { INVALID_CREDENTIALS_MESSAGE, SESSION_ABSOLUTE_TTL_MS } from './auth.constants'
import type { AuthUserDto, LoginDto, LoginResultDto } from './dto/auth.dto'
import { PasswordService } from './password.service'
import { SessionsService } from './sessions.service'
import { destroySession, regenerateSession, saveSession } from './session/session.middleware'

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
  ) {}

  // 取得（必要時建立）綁定目前 session 的 CSRF token
  // 同一請求中 session 剛因絕對期限被銷毀時（request.session 為 undefined），回 CSRF_INVALID 讓前端重新整理後再取，不回 500
  ensureCsrfToken(request: Request): string {
    if (request.session === undefined) throw new AppError('CSRF_INVALID', '登入已逾時，請重新整理頁面後再試')
    request.session.csrfToken ??= generateSecureToken()
    return request.session.csrfToken
  }

  // 帳號不存在、密碼錯誤或帳號非 ACTIVE 一律回相同訊息；帳號不存在時也做一次雜湊驗證，讓時間一致
  async login(request: Request, dto: LoginDto): Promise<LoginResultDto> {
    const email = normalizeEmail(dto.email)
    const user = await this.prisma.adminUser.findUnique({ where: { emailNormalized: email } })

    let passwordValid = false
    if (user?.passwordHash) {
      passwordValid = await this.passwords.verify(user.passwordHash, dto.password)
    } else {
      await this.passwords.verifyAgainstDummy(dto.password)
    }
    if (user === null || user.passwordHash === null || !passwordValid || user.status !== 'ACTIVE') {
      throw new AppError('UNAUTHENTICATED', INVALID_CREDENTIALS_MESSAGE)
    }

    if (this.passwords.needsRehash(user.passwordHash)) {
      const passwordHash = await this.passwords.hash(dto.password)
      await this.prisma.adminUser.update({ where: { id: user.id }, data: { passwordHash } })
    }

    // 更換 session ID 並重新產生 CSRF token，避免 session fixation 與登入前 token 被沿用
    await regenerateSession(request)
    const absoluteExpiresAt = Date.now() + SESSION_ABSOLUTE_TTL_MS
    request.session.userId = user.id
    request.session.authVersion = user.authVersion
    request.session.absoluteExpiresAt = absoluteExpiresAt
    request.session.csrfToken = generateSecureToken()
    request.session.cookie.expires = new Date(absoluteExpiresAt)
    await saveSession(request)

    await this.audit.record({
      actorId: user.id,
      resourceType: 'admin_user',
      resourceId: user.id,
      action: 'auth.login',
      requestId: getRequestId(request),
    })

    return {
      user: toAuthUserDto({ id: user.id, email: user.emailNormalized, displayName: user.displayName, role: user.role }),
      csrfToken: request.session.csrfToken,
    }
  }

  async logout(request: Request, response: Response): Promise<void> {
    await destroySession(request, response, this.config)
  }

  // 登出所有裝置：遞增 auth_version 讓其他 session 失效，再銷毀目前 session
  async logoutAll(user: AuthenticatedUser, request: Request, response: Response): Promise<void> {
    await runInTransaction(this.prisma, async (tx) => {
      await this.sessions.revokeAllForUser(user.id, tx)
      await this.audit.record(
        {
          actorId: user.id,
          resourceType: 'admin_user',
          resourceId: user.id,
          action: 'auth.logout_all',
          requestId: getRequestId(request),
        },
        tx,
      )
    })
    await destroySession(request, response, this.config)
  }
}

export function toAuthUserDto(user: AuthenticatedUser): AuthUserDto {
  return { id: user.id, email: user.email, displayName: user.displayName, role: user.role }
}
