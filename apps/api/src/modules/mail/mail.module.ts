import { Module } from '@nestjs/common'
import { MailService } from './mail.service'

// 寄信（Nodemailer SMTP，本機 Mailpit）。需要寄信的模組 imports: [MailModule] 後注入 MailService
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
