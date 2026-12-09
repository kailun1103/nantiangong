import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common'
import type { Request } from 'express'
import type { AdminRole } from '../../generated/prisma/enums'
import { AppError } from '../errors/app-error'
import type { AuthenticatedUser } from './authenticated-user'

export const IS_PUBLIC_KEY = 'auth:isPublic'
export const ROLES_KEY = 'auth:roles'
export const SKIP_CSRF_KEY = 'auth:skipCsrf'
export const RATE_LIMIT_KEY = 'auth:rateLimit'

// 不需登入的端點（全域 AuthGuard 預設要求登入）。可標在 method 或 controller
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true)

// 限定角色，例如 @Roles('SUPERVISOR')；未標示則任何已登入帳號皆可
export const Roles = (...roles: AdminRole[]): MethodDecorator & ClassDecorator => SetMetadata(ROLES_KEY, roles)

// 不靠 Cookie 身分的公開變更端點（例如公開預約）略過 CSRF token 檢查；Origin／Referer 仍會檢查
export const SkipCsrf = (): MethodDecorator & ClassDecorator => SetMetadata(SKIP_CSRF_KEY, true)

// 限流分組：login（登入）、public（公開表單：預約、忘記密碼、接受邀請、重設密碼）。數值由 .env 設定
export type RateLimitBucket = 'login' | 'public'
export const RATE_LIMIT_BUCKETS: readonly RateLimitBucket[] = ['login', 'public']
export const RateLimit = (bucket: RateLimitBucket): MethodDecorator & ClassDecorator =>
  SetMetadata(RATE_LIMIT_KEY, bucket)

// 取得目前登入者；只能用在需要登入的端點
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
  const request = ctx.switchToHttp().getRequest<Request>()
  if (request.user === undefined) throw new AppError('UNAUTHENTICATED')
  return request.user
})
