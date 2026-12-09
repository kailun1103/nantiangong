import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { createTransport, type Transporter } from 'nodemailer'
import { AppError } from '../../common/errors/app-error'
import { AppConfig } from '../../config/app-config'

export interface MailMessage {
  to: string
  subject: string
  text: string
  html: string
  // 紀錄用的信件種類（例如 invite、password_reset），不放連結或 token
  category: string
}

// SMTP 連線、問候與傳輸的逾時；SMTP 無回應時不讓請求無限等待
const SMTP_TIMEOUT_MS = 10_000

// 寄信（Nodemailer SMTP；本機為 Mailpit）。
// - 呼叫端須在資料交易之外呼叫，失敗時拋出 MAIL_DELIVERY_FAILED，不假裝成功；
// - 伺服器紀錄只寫信件種類、收件網域與錯誤代碼，不寫信件內容、連結、token 或 SMTP 帳密。
@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly logger = new Logger(MailService.name)
  private readonly transporter: Transporter

  constructor(private readonly config: AppConfig) {
    const { host, port, secure, user, password } = config.smtp
    this.transporter = createTransport({
      host,
      port,
      secure,
      ...(user !== undefined && password !== undefined ? { auth: { user, pass: password } } : {}),
      connectionTimeout: SMTP_TIMEOUT_MS,
      greetingTimeout: SMTP_TIMEOUT_MS,
      socketTimeout: SMTP_TIMEOUT_MS,
      // 不輸出 SMTP 對話內容（可能含收件人與信件內文）
      logger: false,
      debug: false,
    })
  }

  async send(message: MailMessage): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.config.smtp.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
      })
    } catch (error) {
      this.logger.warn(
        `寄信失敗：category=${message.category} recipientDomain=${recipientDomain(message.to)} reason=${describeMailError(error)}`,
      )
      throw new AppError('MAIL_DELIVERY_FAILED', { cause: new Error(describeMailError(error)) })
    }
  }

  onModuleDestroy(): void {
    this.transporter.close()
  }
}

// 只取網域，紀錄可判斷收件端問題又不留下完整 email
function recipientDomain(email: string): string {
  const at = email.lastIndexOf('@')
  return at === -1 ? 'unknown' : email.slice(at + 1)
}

// 只輸出錯誤代碼與 SMTP 回應碼；不輸出錯誤訊息原文，避免夾帶帳號或伺服器回應內容
export function describeMailError(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'unknown'
  const code = Reflect.get(error, 'code')
  const responseCode = Reflect.get(error, 'responseCode')
  const parts: string[] = []
  if (typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code)) parts.push(code)
  if (typeof responseCode === 'number') parts.push(`smtp-${responseCode}`)
  return parts.length > 0 ? parts.join('/') : 'unknown'
}
