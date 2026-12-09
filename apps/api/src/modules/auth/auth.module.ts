import { Module } from '@nestjs/common'
import { APP_GUARD, Reflector } from '@nestjs/core'
import { ThrottlerModule } from '@nestjs/throttler'
import { AppConfig } from '../../config/app-config'
import { MailModule } from '../mail/mail.module'
import { AccountMailService } from './account-mail.service'
import { AccountTokensService } from './account-tokens.service'
import { AccountController } from './account.controller'
import { AccountService } from './account.service'
import { AuthController } from './auth.controller'
import { AuthService } from './auth.service'
import { AuthGuard } from './guards/auth.guard'
import { CsrfGuard } from './guards/csrf.guard'
import { RateLimitGuard } from './guards/rate-limit.guard'
import { RolesGuard } from './guards/roles.guard'
import { PasswordService } from './password.service'
import { createThrottlerOptions } from './rate-limit'
import { SessionStoreService } from './session/session-store.service'
import { SessionsService } from './sessions.service'

// 登入核心與本人帳號功能。全域 guard 依序執行：限流 → 登入（@Public 例外）→ CSRF → 角色
// 帳號模組需要 PasswordService／SessionsService／一次性憑證與帳號信件時 imports: [AuthModule]
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [AppConfig, Reflector],
      useFactory: (config: AppConfig, reflector: Reflector) => createThrottlerOptions(config, reflector),
    }),
    MailModule,
  ],
  controllers: [AuthController, AccountController],
  providers: [
    AuthService,
    AccountService,
    AccountTokensService,
    AccountMailService,
    PasswordService,
    SessionsService,
    SessionStoreService,
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  exports: [PasswordService, SessionsService, SessionStoreService, AccountTokensService, AccountMailService],
})
export class AuthModule {}
