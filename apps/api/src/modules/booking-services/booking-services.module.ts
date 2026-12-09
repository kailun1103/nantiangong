import { Module } from '@nestjs/common'
import { BookingServicesController } from './booking-services.controller'
import { BookingServicesService } from './booking-services.service'

// 預約服務政策（/admin/booking-services）。booking_services 列由內容模組建立 SERVICE 時建立；
// 這裡只管理預約開關與特殊日期設定。共用規則見 booking-rules.ts
@Module({
  controllers: [BookingServicesController],
  providers: [BookingServicesService],
})
export class BookingServicesModule {}
