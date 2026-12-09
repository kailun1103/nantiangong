import { Module } from '@nestjs/common'
import { AdminSlotsController } from './admin-slots.controller'
import { PublicSlotsController } from './public-slots.controller'
import { SlotsService } from './slots.service'

// 預約時段（公開 /slots 與 /admin/slots）。所有時段共用同一組接待資源，重疊由資料庫排除限制擋下
@Module({
  controllers: [PublicSlotsController, AdminSlotsController],
  providers: [SlotsService],
})
export class SlotsModule {}
