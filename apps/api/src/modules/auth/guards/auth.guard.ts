import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request, Response } from 'express'
import { IS_PUBLIC_KEY } from '../../../common/auth/decorators'
import { AppError } from '../../../common/errors/app-error'
import { AppConfig } from '../../../config/app-config'
import { PrismaService } from '../../../database/prisma.service'
import { destroySession } from '../session/session.middleware'

// 全域登入檢查：預設所有端點都要登入，@Public() 例外。
// 每次私人請求都查 admin_users：帳號需為 ACTIVE 且 auth_version 與 session 一致，否則銷毀 session 並回 401
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (isPublic === true) return true

    const http = context.switchToHttp()
    const request = http.getRequest<Request>()
    const response = http.getResponse<Response>()
    const session = request.session
    const userId = session?.userId
    const authVersion = session?.authVersion
    const expiresAt = session?.absoluteExpiresAt
    if (userId === undefined || authVersion === undefined || expiresAt === undefined) {
      throw new AppError('UNAUTHENTICATED')
    }
    if (Date.now() >= expiresAt) {
      await destroySession(request, response, this.config)
      throw new AppError('UNAUTHENTICATED', '登入已逾時，請重新登入')
    }

    const user = await this.prisma.adminUser.findUnique({
      where: { id: userId },
      select: { id: true, emailNormalized: true, displayName: true, role: true, status: true, authVersion: true },
    })
    if (user === null || user.status !== 'ACTIVE' || user.authVersion !== authVersion) {
      await destroySession(request, response, this.config)
      throw new AppError('UNAUTHENTICATED', '登入已失效，請重新登入')
    }

    request.user = { id: user.id, email: user.emailNormalized, displayName: user.displayName, role: user.role }
    return true
  }
}
