import { Module } from '@nestjs/common'
import { DashboardController } from './dashboard.controller'
import { DashboardService } from './dashboard.service'

// 後台工作總覽（/admin/dashboard）：預約與內容摘要，兩區可分別失敗
@Module({
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
