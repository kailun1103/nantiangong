import { Injectable } from '@nestjs/common'
import { AppConfig } from '../../config/app-config'
import type { AdminRole } from '../../generated/prisma/enums'
import {
  ACCEPT_INVITE_PATH,
  buildTokenLink,
  renderInviteMail,
  renderPasswordResetMail,
  RESET_PASSWORD_PATH,
} from '../mail/mail-templates'
import { MailService } from '../mail/mail.service'
import { AccountTokensService, INVITE_TOKEN_TTL_MS, PASSWORD_RESET_TOKEN_TTL_MS, type IssuedToken } from './account-tokens.service'

export interface InviteMailTarget {
  email: string
  displayName: string
  role: AdminRole
  inviterName: string
}

export interface ResetMailTarget {
  email: string
  displayName: string
}

// 帳號信件：組連結（token 放在 fragment）、寄出並回寫寄送結果。
// 一律在資料交易提交後呼叫；寄送失敗回寫 FAILED 並拋出 MAIL_DELIVERY_FAILED
@Injectable()
export class AccountMailService {
  constructor(
    private readonly mail: MailService,
    private readonly tokens: AccountTokensService,
    private readonly config: AppConfig,
  ) {}

  async sendInvite(issued: IssuedToken, target: InviteMailTarget): Promise<void> {
    const rendered = renderInviteMail({
      displayName: target.displayName,
      inviterName: target.inviterName,
      role: target.role,
      link: buildTokenLink(this.config.http.appOrigin, ACCEPT_INVITE_PATH, issued.token),
      expiresInHours: INVITE_TOKEN_TTL_MS / 3_600_000,
    })
    await this.deliver(issued.id, { to: target.email, category: 'invite', ...rendered })
  }

  async sendPasswordReset(issued: IssuedToken, target: ResetMailTarget): Promise<void> {
    const rendered = renderPasswordResetMail({
      displayName: target.displayName,
      link: buildTokenLink(this.config.http.appOrigin, RESET_PASSWORD_PATH, issued.token),
      expiresInMinutes: PASSWORD_RESET_TOKEN_TTL_MS / 60_000,
    })
    await this.deliver(issued.id, { to: target.email, category: 'password_reset', ...rendered })
  }

  private async deliver(
    tokenId: string,
    message: { to: string; category: string; subject: string; text: string; html: string },
  ): Promise<void> {
    try {
      await this.mail.send(message)
    } catch (error) {
      await this.tokens.markDelivery(tokenId, 'FAILED')
      throw error
    }
    await this.tokens.markDelivery(tokenId, 'SENT')
  }
}
