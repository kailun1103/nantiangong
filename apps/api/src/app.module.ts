import { Module } from '@nestjs/common'
import { AppConfigModule } from './config/app-config.module'
import { DatabaseModule } from './database/database.module'
import { AdminUsersModule } from './modules/admin-users/admin-users.module'
import { AppointmentsModule } from './modules/appointments/appointments.module'
import { AuditModule } from './modules/audit/audit.module'
import { AuthModule } from './modules/auth/auth.module'
import { BookingServicesModule } from './modules/booking-services/booking-services.module'
import { ContentModule } from './modules/content/content.module'
import { DashboardModule } from './modules/dashboard/dashboard.module'
import { HealthModule } from './modules/health/health.module'
import { InternalSchedulesModule } from './modules/internal-schedules/internal-schedules.module'
import { MailModule } from './modules/mail/mail.module'
import { MediaModule } from './modules/media/media.module'
import { OpsModule } from './modules/ops/ops.module'
import { RetentionModule } from './modules/retention/retention.module'
import { SlotsModule } from './modules/slots/slots.module'

@Module({
  imports: [
    // 基礎（全域）
    AppConfigModule,
    DatabaseModule,
    AuditModule,
    AuthModule,
    HealthModule,
    // 業務模組
    AdminUsersModule,
    MailModule,
    BookingServicesModule,
    SlotsModule,
    InternalSchedulesModule,
    AppointmentsModule,
    DashboardModule,
    ContentModule,
    MediaModule,
    OpsModule,
    RetentionModule,
  ],
})
export class AppModule {}
