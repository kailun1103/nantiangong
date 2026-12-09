import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { ROLES_KEY } from '../../../common/auth/decorators'
import { AppError } from '../../../common/errors/app-error'
import type { AdminRole } from '../../../generated/prisma/enums'

// @Roles('SUPERVISOR') 的角色檢查；在 AuthGuard 之後執行，因此 request.user 已確認
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true
    const roles = this.reflector.getAllAndOverride<AdminRole[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (roles === undefined || roles.length === 0) return true
    const user = context.switchToHttp().getRequest<Request>().user
    if (user === undefined) throw new AppError('UNAUTHENTICATED')
    if (!roles.includes(user.role)) throw new AppError('FORBIDDEN')
    return true
  }
}
