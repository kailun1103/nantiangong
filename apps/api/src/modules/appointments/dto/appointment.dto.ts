import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator'
import { PaginationQueryDto } from '../../../common/http/pagination.dto'
import { AppointmentLogAction, AppointmentStatus } from '../../../generated/prisma/enums'
import { IsCalendarDate, QueryBoolean, Trim, TrimToNull } from '../../booking-services/booking-validators'

// 欄位上限（implementation-plan §7.1）
export const PARTICIPANT_NAME_MAX = 30
export const LINE_ID_MAX = 50
export const PUBLIC_NOTE_MAX = 300
export const INTERNAL_NOTE_MAX = 1000
export const REASON_MAX = 500
export const PHONE_INPUT_MAX = 30
export const EXPORT_ROW_LIMIT = 5000
// 一筆預約最多連續占用的時段數（技術上限，避免異常請求；營運上不設上限）
export const SLOT_COUNT_MAX = 24

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key'
export const APPOINTMENT_SORT_FIELDS = ['startsAt', 'createdAt', 'updatedAt'] as const
export const SORT_ORDERS = ['asc', 'desc'] as const
export const TARGET_STATUSES = ['CONFIRMED', 'COMPLETED', 'CANCELLED', 'REJECTED'] as const

export type AppointmentSortField = (typeof APPOINTMENT_SORT_FIELDS)[number]
export type SortOrder = (typeof SORT_ORDERS)[number]
export type TargetStatus = (typeof TARGET_STATUSES)[number]

// ---- 公開申請 ----

export class CreateAppointmentDto {
  @ApiProperty({ format: 'uuid', description: 'booking_services.id' })
  @IsUUID('all', { message: '請選擇服務' })
  serviceId!: string

  @ApiProperty({ format: 'uuid', description: '第一個時段' })
  @IsUUID('all', { message: '請選擇時段' })
  slotId!: string

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: SLOT_COUNT_MAX,
    description:
      '從 slotId 起連續占用的時段數（含 slotId），未提供時為 1。後續時段必須緊接前一個時段的結束時間、接受同一服務、開放且有名額；' +
      '服務未開啟「可連續預約多個時段」（allowMultiSlot）時只能是 1',
  })
  @IsOptional()
  @IsInt({ message: '時段數必須是整數' })
  @Min(1, { message: '至少要預約一個時段' })
  @Max(SLOT_COUNT_MAX, { message: `一次最多預約 ${SLOT_COUNT_MAX} 個時段` })
  slotCount?: number

  @ApiProperty({ minLength: 1, maxLength: PARTICIPANT_NAME_MAX, description: '接受服務者姓名（一筆一位）' })
  @Trim()
  @IsString({ message: '請輸入姓名' })
  @MinLength(1, { message: '請輸入姓名' })
  @MaxLength(PARTICIPANT_NAME_MAX, { message: `姓名不可超過 ${PARTICIPANT_NAME_MAX} 字` })
  participantName!: string

  @ApiProperty({
    maxLength: PHONE_INPUT_MAX,
    example: '0912-345-678',
    description: '可含空白、括號、連字號、點與 +886；後端正規化後保存',
  })
  @IsString({ message: '請輸入聯絡電話' })
  @MaxLength(PHONE_INPUT_MAX, { message: '電話格式不正確' })
  phone!: string

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: LINE_ID_MAX })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @IsString({ message: 'LINE ID 必須是文字' })
  @MaxLength(LINE_ID_MAX, { message: `LINE ID 不可超過 ${LINE_ID_MAX} 字` })
  lineId?: string | null

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: PUBLIC_NOTE_MAX })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @IsString({ message: '備註必須是文字' })
  @MaxLength(PUBLIC_NOTE_MAX, { message: `備註不可超過 ${PUBLIC_NOTE_MAX} 字` })
  note?: string | null
}

// 回執：只含建立當下的編號、狀態與申請項目；同一 Idempotency-Key 重送時原樣回覆
export class AppointmentReceiptDto {
  @ApiProperty({ example: 'NT261210-7K3QM', description: '申請編號；不授予查閱或修改權限' })
  reference!: string

  @ApiProperty({ enum: AppointmentStatus, enumName: 'AppointmentStatus', description: '建立當下的狀態（PENDING 待宮方確認）' })
  status!: AppointmentStatus

  @ApiProperty({ description: '申請的服務名稱' })
  serviceName!: string

  @ApiProperty({ format: 'date', description: '台北日期' })
  date!: string

  @ApiProperty({ example: '09:00', description: '第一個時段的開始' })
  startTime!: string

  @ApiProperty({ example: '10:00', description: '最後一個時段的結束（多時段時為整段的結束）' })
  endTime!: string

  @ApiProperty({ format: 'date-time' })
  startsAt!: string

  @ApiProperty({ format: 'date-time' })
  endsAt!: string
}

// ---- 後台查詢 ----

export class AppointmentFilterQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'date', description: '預約（時段）台北日期起，含' })
  @IsOptional()
  @IsCalendarDate()
  from?: string

  @ApiPropertyOptional({ format: 'date', description: '預約（時段）台北日期迄，含' })
  @IsOptional()
  @IsCalendarDate()
  to?: string

  @ApiPropertyOptional({ enum: AppointmentStatus, enumName: 'AppointmentStatus' })
  @IsOptional()
  @IsIn(Object.values(AppointmentStatus), { message: '狀態不正確' })
  status?: AppointmentStatus

  @ApiPropertyOptional({ format: 'uuid', description: '目前服務' })
  @IsOptional()
  @IsUUID('all', { message: '服務識別碼格式不正確' })
  serviceId?: string

  @ApiPropertyOptional({ maxLength: 50, description: '姓名、電話或預約編號（部分符合）' })
  @IsOptional()
  @Trim()
  @IsString({ message: '關鍵字必須是文字' })
  @MaxLength(50, { message: '關鍵字過長' })
  q?: string

  @ApiPropertyOptional({ description: 'true：只列等待超過 24 小時的待確認預約（以 createdAt 計算）' })
  @IsOptional()
  @QueryBoolean()
  @IsBoolean({ message: 'overdue 必須是 true 或 false' })
  overdue?: boolean

  @ApiPropertyOptional({ enum: APPOINTMENT_SORT_FIELDS, default: 'startsAt', description: '預設依預約時間；createdAt 為申請時間' })
  @IsOptional()
  @IsIn(APPOINTMENT_SORT_FIELDS, { message: '排序欄位不正確' })
  sort?: AppointmentSortField

  @ApiPropertyOptional({ enum: SORT_ORDERS, default: 'asc' })
  @IsOptional()
  @IsIn(SORT_ORDERS, { message: '排序方向不正確' })
  order?: SortOrder
}

export class AppointmentServiceRefDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  code!: string

  @ApiProperty({ description: '目前名稱' })
  name!: string
}

export class AppointmentSlotRefDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ format: 'date', description: '台北日期' })
  date!: string

  @ApiProperty({ example: '09:00' })
  startTime!: string

  @ApiProperty({ example: '10:00' })
  endTime!: string

  @ApiProperty({ format: 'date-time' })
  startsAt!: string

  @ApiProperty({ format: 'date-time' })
  endsAt!: string
}

export class AppointmentListItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ description: '預約編號' })
  reference!: string

  @ApiProperty({ description: '服務對象姓名' })
  participantName!: string

  @ApiProperty({ description: '正規化後的電話（只有數字，可直接 tel: 撥打）' })
  phone!: string

  @ApiProperty({ enum: AppointmentStatus, enumName: 'AppointmentStatus' })
  status!: AppointmentStatus

  @ApiProperty({ type: () => AppointmentServiceRefDto, description: '目前服務' })
  service!: AppointmentServiceRefDto

  @ApiProperty({ type: () => AppointmentSlotRefDto, description: '目前的第一個時段；預約時間為 slot.startsAt ～ endSlot.endsAt' })
  slot!: AppointmentSlotRefDto

  @ApiProperty({ type: () => AppointmentSlotRefDto, description: '目前的最後一個時段；只占一個時段時與 slot 相同' })
  endSlot!: AppointmentSlotRefDto

  @ApiProperty({ type: 'integer', minimum: 1, description: '占用的連續時段數' })
  slotCount!: number

  @ApiProperty({ description: '建立時的服務名稱' })
  serviceNameSnapshot!: string

  @ApiProperty({ description: '待確認且申請已超過 24 小時（不會自動失效）' })
  waitingOverdue!: boolean

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: '個人資料刪除時間（滿三年自動清除或管理員提前刪除）；有值時姓名為替代文字、電話為空字串，且不能再處理',
  })
  erasedAt!: string | null

  @ApiProperty({ type: 'integer', minimum: 1, description: '樂觀鎖版本；操作時帶 expectedVersion' })
  version!: number

  @ApiProperty({ format: 'date-time', description: '申請時間' })
  createdAt!: string

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string
}

export class AppointmentSnapshotDto {
  @ApiProperty()
  serviceCode!: string

  @ApiProperty()
  serviceName!: string

  @ApiProperty({ format: 'date' })
  date!: string

  @ApiProperty({ example: '09:00' })
  startTime!: string

  @ApiProperty({ example: '10:00' })
  endTime!: string

  @ApiProperty({ format: 'date-time' })
  startsAt!: string

  @ApiProperty({ format: 'date-time' })
  endsAt!: string
}

export class AppointmentDetailDto extends AppointmentListItemDto {
  @ApiProperty({ type: String, nullable: true, description: '僅供人工參考，非推播識別碼' })
  lineId!: string | null

  @ApiProperty({ type: String, nullable: true, description: '民眾備註' })
  note!: string | null

  @ApiProperty({ type: String, nullable: true, description: '內部備註（不公開）' })
  internalNote!: string | null

  @ApiProperty({ type: () => AppointmentSnapshotDto, description: '建立時的服務與時段' })
  snapshot!: AppointmentSnapshotDto

  @ApiProperty({
    enum: TARGET_STATUSES,
    enumName: 'AppointmentTargetStatus',
    isArray: true,
    description: '目前可以變更成的狀態（完成只在已確認且時段已開始時出現）',
  })
  allowedStatuses!: TargetStatus[]

  @ApiProperty({ description: '可改期（待確認或已確認）' })
  canReschedule!: boolean
}

export class AppointmentActorDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  displayName!: string
}

export class AppointmentLogDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ enum: AppointmentLogAction, enumName: 'AppointmentLogAction' })
  action!: AppointmentLogAction

  @ApiProperty({ type: () => AppointmentActorDto, nullable: true, description: '後台操作者；民眾申請為 null' })
  actor!: AppointmentActorDto | null

  @ApiProperty({ enum: AppointmentStatus, enumName: 'AppointmentStatus', nullable: true })
  fromStatus!: AppointmentStatus | null

  @ApiProperty({ enum: AppointmentStatus, enumName: 'AppointmentStatus', nullable: true })
  toStatus!: AppointmentStatus | null

  @ApiProperty({ type: () => AppointmentSlotRefDto, nullable: true, description: '改期前的第一個時段' })
  fromSlot!: AppointmentSlotRefDto | null

  @ApiProperty({ type: () => AppointmentSlotRefDto, nullable: true, description: '改期後（或建立時）的第一個時段' })
  toSlot!: AppointmentSlotRefDto | null

  @ApiProperty({ type: () => AppointmentSlotRefDto, nullable: true, description: '改期前的最後一個時段；時間為 fromSlot.startsAt ～ fromEndSlot.endsAt' })
  fromEndSlot!: AppointmentSlotRefDto | null

  @ApiProperty({ type: () => AppointmentSlotRefDto, nullable: true, description: '改期後（或建立時）的最後一個時段' })
  toEndSlot!: AppointmentSlotRefDto | null

  @ApiProperty({ type: () => AppointmentServiceRefDto, nullable: true })
  fromService!: AppointmentServiceRefDto | null

  @ApiProperty({ type: () => AppointmentServiceRefDto, nullable: true })
  toService!: AppointmentServiceRefDto | null

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null

  @ApiProperty({ format: 'date-time' })
  createdAt!: string
}

// ---- 後台操作 ----

export class UpdateAppointmentStatusDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本必須是正整數' })
  expectedVersion!: number

  @ApiProperty({ enum: TARGET_STATUSES, enumName: 'AppointmentTargetStatus' })
  @IsIn(TARGET_STATUSES, { message: '目標狀態不正確' })
  status!: TargetStatus

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: REASON_MAX, description: '取消、不受理必填' })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @IsString({ message: '原因必須是文字' })
  @MaxLength(REASON_MAX, { message: `原因不可超過 ${REASON_MAX} 字` })
  reason?: string | null
}

export class RescheduleAppointmentDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本必須是正整數' })
  expectedVersion!: number

  @ApiProperty({ format: 'uuid', description: '新的服務（可與原本相同）' })
  @IsUUID('all', { message: '請選擇服務' })
  serviceId!: string

  @ApiProperty({ format: 'uuid', description: '新的第一個時段' })
  @IsUUID('all', { message: '請選擇時段' })
  slotId!: string

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: SLOT_COUNT_MAX,
    description:
      '從 slotId 起連續占用的時段數，未提供時維持目前的時段數；規則同建立申請（服務需允許連續預約多個時段才可大於 1；' +
      '服務已關閉此設定時，維持原服務可保持或縮短原本的長度，不能變長）',
  })
  @IsOptional()
  @IsInt({ message: '時段數必須是整數' })
  @Min(1, { message: '至少要預約一個時段' })
  @Max(SLOT_COUNT_MAX, { message: `一次最多預約 ${SLOT_COUNT_MAX} 個時段` })
  slotCount?: number

  @ApiProperty({ minLength: 1, maxLength: REASON_MAX })
  @Trim()
  @IsString({ message: '請填寫改期原因' })
  @MinLength(1, { message: '請填寫改期原因' })
  @MaxLength(REASON_MAX, { message: `原因不可超過 ${REASON_MAX} 字` })
  reason!: string
}

export class EraseAppointmentDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本必須是正整數' })
  expectedVersion!: number
}

export class UpdateAppointmentNotesDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本必須是正整數' })
  expectedVersion!: number

  @ApiProperty({ type: String, nullable: true, maxLength: INTERNAL_NOTE_MAX, description: '空字串或 null 清除' })
  @TrimToNull()
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @IsString({ message: '內部備註必須是文字' })
  @MaxLength(INTERNAL_NOTE_MAX, { message: `內部備註不可超過 ${INTERNAL_NOTE_MAX} 字` })
  internalNote!: string | null
}
