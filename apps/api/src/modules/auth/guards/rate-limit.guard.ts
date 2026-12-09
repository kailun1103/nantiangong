import { type ExecutionContext, Injectable } from '@nestjs/common'
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler'
import type { Response } from 'express'
import { AppError } from '../../../common/errors/app-error'

// @nestjs/throttler 對具名 throttler 只送 Retry-After-<name>；這裡補上標準 Retry-After（秒），並統一錯誤格式
@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  protected override async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    const response = context.switchToHttp().getResponse<Response>()
    response.setHeader('Retry-After', String(Math.max(1, Math.ceil(detail.timeToBlockExpire))))
    throw new AppError('RATE_LIMITED')
  }
}
