import { Module } from '@nestjs/common'
import { InternalSchedulesController } from './internal-schedules.controller'
import { InternalSchedulesService } from './internal-schedules.service'

// 內部行程（/admin/internal-schedules）：後台行事曆用，與行程重疊的時間不能建立或移入時段
@Module({
  controllers: [InternalSchedulesController],
  providers: [InternalSchedulesService],
})
export class InternalSchedulesModule {}
