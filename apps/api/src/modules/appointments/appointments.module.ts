import { Module } from '@nestjs/common'
import { AdminAppointmentsController } from './admin-appointments.controller'
import { AppointmentAdminService } from './appointment-admin.service'
import { AppointmentRetentionService } from './appointment-retention.service'
import { AppointmentsService } from './appointments.service'
import { PublicAppointmentsController } from './public-appointments.controller'

// 預約申請（公開 POST /appointments）與後台處理（/admin/appointments）
@Module({
  controllers: [PublicAppointmentsController, AdminAppointmentsController],
  providers: [AppointmentsService, AppointmentAdminService, AppointmentRetentionService],
  exports: [AppointmentRetentionService],
})
export class AppointmentsModule {}
