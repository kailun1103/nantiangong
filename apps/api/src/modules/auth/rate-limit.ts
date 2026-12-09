import type { ExecutionContext } from '@nestjs/common'
import type { Reflector } from '@nestjs/core'
import type { ThrottlerModuleOptions, ThrottlerOptions } from '@nestjs/throttler'
import { RATE_LIMIT_BUCKETS, RATE_LIMIT_KEY, type RateLimitBucket } from '../../common/auth/decorators'
import type { AppConfig } from '../../config/app-config'

// 限流只套用在標了 @RateLimit(bucket) 的端點；同一 bucket 在不同端點各自計數，依來源 IP 區分。
// 單程序 in-memory 計數，多副本部署時需改用共用 storage。
export function createThrottlerOptions(config: AppConfig, reflector: Reflector): ThrottlerModuleOptions {
  const throttlers: ThrottlerOptions[] = RATE_LIMIT_BUCKETS.map((bucket) => ({
    name: bucket,
    limit: config.rateLimit[bucket].limit,
    ttl: config.rateLimit[bucket].ttlMs,
    skipIf: (context: ExecutionContext) => resolveBucket(reflector, context) !== bucket,
  }))
  return { throttlers }
}

function resolveBucket(reflector: Reflector, context: ExecutionContext): RateLimitBucket | undefined {
  return reflector.getAllAndOverride<RateLimitBucket | undefined>(RATE_LIMIT_KEY, [
    context.getHandler(),
    context.getClass(),
  ])
}
