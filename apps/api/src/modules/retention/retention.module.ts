import { Module } from '@nestjs/common'
import { AppointmentsModule } from '../appointments/appointments.module'
import { RetentionScheduler } from './retention-scheduler.service'

// 個資保存期限：每天清除期滿的預約個資與備份
@Module({ imports: [AppointmentsModule], providers: [RetentionScheduler] })
export class RetentionModule {}
