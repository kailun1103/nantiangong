import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator'
import { AppointmentStatus } from '../../../generated/prisma/enums'
import { IsCalendarDate, IsClockTime, TrimToNull } from '../../booking-services/booking-validators'

export const SLOT_INTERNAL_NOTE_MAX = 500
export const SLOT_CAPACITY_MAX = 99
export const SLOT_COPY_MAX_SOURCES = 50
export const SLOT_COPY_MAX_TARGET_DATES = 62
export const PUBLIC_SLOT_STATUSES = ['AVAILABLE', 'FULL', 'CLOSED'] as const
export const SLOT_COPY_ITEM_STATUSES = ['READY', 'CREATED', 'CONFLICT', 'INVALID'] as const

// ---- 公開 ----

export class PublicSlotsQueryDto {
  @ApiProperty({ format: 'uuid', description: 'booking_services.id（/public/services 的 booking.serviceId）' })
  @IsUUID('all', { message: '服務識別碼格式不正確' })
  serviceId!: string

  @ApiPropertyOptional({ format: 'date', description: '台北日期起（含），預設為預約窗口起日；超出窗口的部分不回傳' })
  @IsOptional()
  @IsCalendarDate()
  from?: string

  @ApiPropertyOptional({ format: 'date', description: '台北日期迄（含），預設為預約窗口迄日' })
  @IsOptional()
  @IsCalendarDate()
  to?: string
}

export class BookingWindowDto {
  @ApiProperty({ format: 'date', description: '可申請的第一天（台北日期）' })
  from!: string

  @ApiProperty({ format: 'date', description: '可申請的最後一天（台北日期，含）' })
  to!: string
}

export class PublicSlotDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ format: 'date', description: '台北日期' })
  date!: string

  @ApiProperty({ example: '09:00', description: '台北時間 HH:mm' })
  startTime!: string

  @ApiProperty({ example: '10:00', description: '台北時間 HH:mm' })
  endTime!: string

  @ApiProperty({ format: 'date-time' })
  startsAt!: string

  @ApiProperty({ format: 'date-time' })
  endsAt!: string

  @ApiProperty({ type: 'integer', minimum: 0, description: '剩餘名額；關閉時為 0' })
  remaining!: number

  @ApiProperty({
    enum: PUBLIC_SLOT_STATUSES,
    enumName: 'PublicSlotStatus',
    description: 'AVAILABLE 可申請；FULL 額滿；CLOSED 宮方暫停此時段',
  })
  status!: (typeof PUBLIC_SLOT_STATUSES)[number]
}

export class PublicSlotsDto {
  @ApiProperty({ format: 'uuid' })
  serviceId!: string

  @ApiProperty({ type: () => BookingWindowDto, description: '目前公開的預約窗口' })
  window!: BookingWindowDto

  @ApiProperty({ type: () => PublicSlotDto, isArray: true, description: '依開始時間排序' })
  slots!: PublicSlotDto[]
}

// ---- 後台 ----

export class SlotServiceRefDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  code!: string

  @ApiProperty({ description: '目前名稱' })
  name!: string
}

export class AdminSlotDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ format: 'date', description: '台北日期（以開始時間為準）' })
  date!: string

  @ApiProperty({ example: '09:00' })
  startTime!: string

  @ApiProperty({ example: '10:00' })
  endTime!: string

  @ApiProperty({ format: 'date-time' })
  startsAt!: string

  @ApiProperty({ format: 'date-time' })
  endsAt!: string

  @ApiProperty({ type: 'integer', minimum: 1, description: '所有接受的服務共用的名額' })
  capacity!: number

  @ApiProperty({ description: '開放申請；關閉只停止新申請，既有預約保留' })
  isOpen!: boolean

  @ApiProperty({ type: String, nullable: true, description: '內部說明（不公開）' })
  internalNote!: string | null

  @ApiProperty({ type: () => SlotServiceRefDto, isArray: true, description: '接受的服務' })
  services!: SlotServiceRefDto[]

  @ApiProperty({ type: 'integer', minimum: 0, description: '有效預約數（待確認＋已確認）；名額不可低於此數' })
  activeCount!: number

  @ApiProperty({ type: 'integer', minimum: 0, description: '剩餘名額' })
  remaining!: number

  @ApiProperty({ type: 'integer', minimum: 0, description: '此時段的全部預約數（含已取消等終態）' })
  appointmentCount!: number

  @ApiProperty({ description: '已有預約紀錄，起訖時間固定（請改用預約改期）' })
  timeLocked!: boolean

  @ApiProperty({ type: 'integer', minimum: 1 })
  version!: number

  @ApiProperty({ format: 'date-time' })
  createdAt!: string

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string
}

export class SlotActiveAppointmentDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ description: '預約編號' })
  reference!: string

  @ApiProperty({ description: '服務對象姓名' })
  participantName!: string

  @ApiProperty({ enum: AppointmentStatus, enumName: 'AppointmentStatus' })
  status!: AppointmentStatus

  @ApiProperty({ format: 'uuid' })
  serviceId!: string

  @ApiProperty({ description: '服務目前名稱' })
  serviceName!: string

  @ApiProperty({ example: '09:00', description: '這筆預約整段的開始（可能早於此時段）' })
  startTime!: string

  @ApiProperty({ example: '12:00', description: '這筆預約整段的結束（可能晚於此時段）' })
  endTime!: string

  @ApiProperty({ type: 'integer', minimum: 1, description: '這筆預約占用的連續時段數' })
  slotCount!: number
}

export class SlotActorDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  displayName!: string
}

export class AdminSlotDetailDto extends AdminSlotDto {
  @ApiProperty({
    type: () => SlotActiveAppointmentDto,
    isArray: true,
    description: '占用此時段的有效預約（含從較早時段開始、連續占用到此時段的預約）；移除服務前需先處理使用該服務的預約',
  })
  activeAppointments!: SlotActiveAppointmentDto[]

  @ApiProperty({
    type: () => SlotActorDto,
    nullable: true,
    description: '最後修改時段設定的管理員；沒有修改過時為建立者（含複製）；初始化資料建立的時段為 null',
  })
  updatedBy!: SlotActorDto | null
}

export class AdminSlotListQueryDto {
  @ApiProperty({ format: 'date', description: '台北日期起（含）' })
  @IsCalendarDate()
  from!: string

  @ApiProperty({ format: 'date', description: '台北日期迄（含）；區間最長 93 天' })
  @IsCalendarDate()
  to!: string

  @ApiPropertyOptional({ format: 'uuid', description: '只列接受此服務的時段' })
  @IsOptional()
  @IsUUID('all', { message: '服務識別碼格式不正確' })
  serviceId?: string
}

export class CreateSlotDto {
  @ApiProperty({ format: 'date', description: '台北日期' })
  @IsCalendarDate()
  date!: string

  @ApiProperty({ example: '09:00', description: '台北時間 HH:mm' })
  @IsClockTime()
  startTime!: string

  @ApiProperty({ example: '10:00', description: '台北時間 HH:mm，必須晚於開始' })
  @IsClockTime()
  endTime!: string

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: SLOT_CAPACITY_MAX, default: 1 })
  @IsOptional()
  @IsInt({ message: '名額必須是整數' })
  @Min(1, { message: '名額至少為 1' })
  @Max(SLOT_CAPACITY_MAX, { message: `名額不可超過 ${SLOT_CAPACITY_MAX}` })
  capacity?: number

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean({ message: '開放狀態必須是 true 或 false' })
  isOpen?: boolean

  @ApiProperty({ type: String, format: 'uuid', isArray: true, minItems: 1, description: '接受的服務（booking_services.id）' })
  @IsArray({ message: '請選擇接受的服務' })
  @ArrayMinSize(1, { message: '請至少選擇一項服務' })
  @ArrayMaxSize(50, { message: '服務數量過多' })
  @ArrayUnique({ message: '服務不可重複' })
  @IsUUID('all', { each: true, message: '服務識別碼格式不正確' })
  serviceIds!: string[]

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: SLOT_INTERNAL_NOTE_MAX })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @IsString({ message: '內部說明必須是文字' })
  @MaxLength(SLOT_INTERNAL_NOTE_MAX, { message: `內部說明不可超過 ${SLOT_INTERNAL_NOTE_MAX} 字` })
  internalNote?: string | null
}

export class UpdateSlotDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本必須是正整數' })
  expectedVersion!: number

  @ApiPropertyOptional({ format: 'date', description: '改時間：台北日期；已有預約紀錄時不可修改' })
  @IsOptional()
  @IsCalendarDate()
  date?: string

  @ApiPropertyOptional({ example: '09:00' })
  @IsOptional()
  @IsClockTime()
  startTime?: string

  @ApiPropertyOptional({ example: '10:00' })
  @IsOptional()
  @IsClockTime()
  endTime?: string

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: SLOT_CAPACITY_MAX, description: '不可低於目前有效預約數' })
  @IsOptional()
  @IsInt({ message: '名額必須是整數' })
  @Min(1, { message: '名額至少為 1' })
  @Max(SLOT_CAPACITY_MAX, { message: `名額不可超過 ${SLOT_CAPACITY_MAX}` })
  capacity?: number

  @ApiPropertyOptional({ description: '關閉只停止新申請，既有預約保留' })
  @IsOptional()
  @IsBoolean({ message: '開放狀態必須是 true 或 false' })
  isOpen?: boolean

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    isArray: true,
    minItems: 1,
    description: '接受的服務（完整清單）；移除仍有有效預約的服務會被拒絕',
  })
  @IsOptional()
  @IsArray({ message: '請選擇接受的服務' })
  @ArrayMinSize(1, { message: '請至少選擇一項服務' })
  @ArrayMaxSize(50, { message: '服務數量過多' })
  @ArrayUnique({ message: '服務不可重複' })
  @IsUUID('all', { each: true, message: '服務識別碼格式不正確' })
  serviceIds?: string[]

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: SLOT_INTERNAL_NOTE_MAX })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @IsString({ message: '內部說明必須是文字' })
  @MaxLength(SLOT_INTERNAL_NOTE_MAX, { message: `內部說明不可超過 ${SLOT_INTERNAL_NOTE_MAX} 字` })
  internalNote?: string | null
}

export class CopySlotsDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    minItems: 1,
    maxItems: SLOT_COPY_MAX_SOURCES,
    description: '要複製設定的時段（時刻、長度、名額、開放狀態、服務、內部說明）；不複製預約',
  })
  @IsArray({ message: '請選擇要複製的時段' })
  @ArrayMinSize(1, { message: '請至少選擇一個時段' })
  @ArrayMaxSize(SLOT_COPY_MAX_SOURCES, { message: `一次最多複製 ${SLOT_COPY_MAX_SOURCES} 個時段` })
  @ArrayUnique({ message: '時段不可重複' })
  @IsUUID('all', { each: true, message: '時段識別碼格式不正確' })
  sourceSlotIds!: string[]

  @ApiProperty({
    type: String,
    format: 'date',
    isArray: true,
    minItems: 1,
    maxItems: SLOT_COPY_MAX_TARGET_DATES,
    description: '目標台北日期',
  })
  @IsArray({ message: '請選擇目標日期' })
  @ArrayMinSize(1, { message: '請至少選擇一個日期' })
  @ArrayMaxSize(SLOT_COPY_MAX_TARGET_DATES, { message: `一次最多 ${SLOT_COPY_MAX_TARGET_DATES} 個日期` })
  @ArrayUnique({ message: '日期不可重複' })
  @IsCalendarDate({ each: true })
  targetDates!: string[]

  @ApiProperty({ description: 'true 只預覽（不寫入），false 實際建立沒有衝突的項目' })
  @IsBoolean({ message: 'dryRun 必須是 true 或 false' })
  dryRun!: boolean
}

export class SlotCopyItemDto {
  @ApiProperty({ format: 'uuid' })
  sourceSlotId!: string

  @ApiProperty({ format: 'date' })
  targetDate!: string

  @ApiProperty({ example: '09:00' })
  startTime!: string

  @ApiProperty({ example: '10:00' })
  endTime!: string

  @ApiProperty({ format: 'date-time' })
  startsAt!: string

  @ApiProperty({ format: 'date-time' })
  endsAt!: string

  @ApiProperty({
    enum: SLOT_COPY_ITEM_STATUSES,
    enumName: 'SlotCopyItemStatus',
    description: 'READY 預覽可建立；CREATED 已建立；CONFLICT 與既有／本次其他時段重疊；INVALID 日期已過等無法建立',
  })
  status!: (typeof SLOT_COPY_ITEM_STATUSES)[number]

  @ApiProperty({ type: String, nullable: true, description: '衝突或無法建立的原因' })
  message!: string | null

  @ApiProperty({ type: String, format: 'uuid', isArray: true, description: '重疊的既有時段' })
  conflictSlotIds!: string[]

  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: '建立的新時段（status = CREATED）' })
  createdSlotId!: string | null
}

export class SlotCopyResultDto {
  @ApiProperty()
  dryRun!: boolean

  @ApiProperty({ type: () => SlotCopyItemDto, isArray: true, description: '依目標日期、開始時間排序' })
  items!: SlotCopyItemDto[]

  @ApiProperty({ type: 'integer', minimum: 0, description: 'READY（預覽）或 CREATED 的筆數' })
  okCount!: number

  @ApiProperty({ type: 'integer', minimum: 0, description: 'CONFLICT 與 INVALID 的筆數' })
  failedCount!: number
}
