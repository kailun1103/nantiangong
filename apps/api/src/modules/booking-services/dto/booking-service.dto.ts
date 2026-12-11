import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsInt, IsOptional, Min } from 'class-validator'

export const BOOKING_SERVICE_PUBLIC_STATUSES = ['PUBLISHED', 'UNPUBLISHED', 'ARCHIVED'] as const

export class BookingServiceActorDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  displayName!: string
}

// 後台預約服務設定（預約政策）；公開介紹在內容模組，兩者分開修改
export class BookingServiceDto {
  @ApiProperty({ format: 'uuid', description: 'booking_services.id；預約、時段都以此識別服務' })
  id!: string

  @ApiProperty({ description: '穩定識別碼，改文案不變' })
  code!: string

  @ApiProperty({ format: 'uuid', description: '對應的 SERVICE 內容；修改介紹請到 /admin/content/services/:contentEntryId' })
  contentEntryId!: string

  @ApiProperty({ description: '目前名稱（已發布版本優先，否則草稿）' })
  name!: string

  @ApiProperty({ type: String, nullable: true })
  slug!: string | null

  @ApiProperty({
    enum: BOOKING_SERVICE_PUBLIC_STATUSES,
    enumName: 'BookingServicePublicStatus',
    description: 'PUBLISHED 官網可見；UNPUBLISHED 未發布或已下架；ARCHIVED 已封存',
  })
  publicStatus!: (typeof BOOKING_SERVICE_PUBLIC_STATUSES)[number]

  @ApiProperty({ description: '預約開關；民眾可申請還需內容已發布與接受此服務的時段' })
  bookingEnabled!: boolean

  @ApiProperty({ description: '特殊日期服務（只出現在明確加入此服務的時段，由宮方排定）' })
  specialDateOnly!: boolean

  @ApiProperty({ description: '可連續預約多個時段（例如以一小時為單位、可約多個小時）；關閉時一筆只占一個時段' })
  allowMultiSlot!: boolean

  @ApiProperty({ description: '內容已發布且預約開啟，民眾可以申請' })
  bookable!: boolean

  @ApiProperty({ type: 'integer', minimum: 0, description: '接受此服務、尚未開始的時段數' })
  futureSlotCount!: number

  @ApiProperty({ type: 'integer', minimum: 0, description: '其中開放中的時段數' })
  futureOpenSlotCount!: number

  @ApiProperty({ type: 'integer', minimum: 0, description: '此服務尚未結束的有效預約數（待確認＋已確認；連續多個時段的預約以最後一個時段的結束判斷）' })
  futureActiveAppointmentCount!: number

  @ApiProperty({ type: 'integer', minimum: 1, description: '樂觀鎖版本；PATCH 時帶 expectedVersion' })
  version!: number

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string

  @ApiProperty({
    type: () => BookingServiceActorDto,
    nullable: true,
    description: '最後一次修改預約設定的管理員；尚未修改過（由內容建立或初始化資料）為 null',
  })
  updatedBy!: BookingServiceActorDto | null
}

export class UpdateBookingServiceDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本必須是正整數' })
  expectedVersion!: number

  @ApiPropertyOptional({ description: '預約開關' })
  @IsOptional()
  @IsBoolean({ message: '預約開關必須是 true 或 false' })
  bookingEnabled?: boolean

  @ApiPropertyOptional({ description: '特殊日期服務' })
  @IsOptional()
  @IsBoolean({ message: '特殊日期設定必須是 true 或 false' })
  specialDateOnly?: boolean

  @ApiPropertyOptional({ description: '可連續預約多個時段；關閉只影響新申請，既有的多時段預約保留' })
  @IsOptional()
  @IsBoolean({ message: '連續預約設定必須是 true 或 false' })
  allowMultiSlot?: boolean
}
