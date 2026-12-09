import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { SKIP_CSRF_KEY } from '../../../common/auth/decorators'
import { AppError } from '../../../common/errors/app-error'
import { timingSafeEqualString } from '../../../common/security/tokens'
import { AppConfig } from '../../../config/app-config'
import { CSRF_HEADER } from '../auth.constants'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// CSRF 防護（含登入）：
// 1. 所有變更請求的 Origin（或 Referer）必須等於 APP_ORIGIN
// 2. 除 @SkipCsrf() 外，X-CSRF-Token 必須等於 session 綁定的 token（固定時間比較）
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true
    const request = context.switchToHttp().getRequest<Request>()
    if (SAFE_METHODS.has(request.method.toUpperCase())) return true

    if (!this.isAllowedOrigin(request)) {
      throw new AppError('CSRF_INVALID', '請求來源不符，請從網站頁面重新操作')
    }

    const skip = this.reflector.getAllAndOverride<boolean | undefined>(SKIP_CSRF_KEY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (skip === true) return true

    const expected = request.session?.csrfToken
    const provided = request.get(CSRF_HEADER)
    if (expected === undefined || provided === undefined || !timingSafeEqualString(expected, provided)) {
      throw new AppError('CSRF_INVALID')
    }
    return true
  }

  private isAllowedOrigin(request: Request): boolean {
    const origin = request.get('Origin')
    if (origin !== undefined) return origin === this.config.http.appOrigin
    const referer = request.get('Referer')
    if (referer === undefined) return false
    return originOf(referer) === this.config.http.appOrigin
  }
}

function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin
  } catch {
    // 無法解析的 Referer 視為來源不符
    return undefined
  }
}
