import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { Type } from 'class-transformer'
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min, MinLength, ValidateIf } from 'class-validator'
import { IsCalendarDate, IsClockTime, Trim, TrimToNull } from '../../booking-services/booking-validators'

export const INTERNAL_SCHEDULE_TITLE_MAX = 60
export const INTERNAL_SCHEDULE_NOTE_MAX = 500

// 內部行程：只在後台日曆顯示；與行程重疊的時間不能建立或移入時段

export class InternalScheduleDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ maxLength: INTERNAL_SCHEDULE_TITLE_MAX })
  title!: string

  @ApiProperty({ type: String, nullable: true, maxLength: INTERNAL_SCHEDULE_NOTE_MAX })
  note!: string | null

  @ApiProperty({ description: '整天（台北當日 00:00 到次日 00:00）' })
  allDay!: boolean

  @ApiProperty({ format: 'date', description: '台北日期' })
  date!: string

  @ApiProperty({ type: String, nullable: true, example: '09:00', description: '台北時間 HH:mm；整天時為 null' })
  startTime!: string | null

  @ApiProperty({ type: String, nullable: true, example: '12:00', description: '台北時間 HH:mm；整天時為 null' })
  endTime!: string | null

  @ApiProperty({ format: 'date-time' })
  startsAt!: string

  @ApiProperty({ format: 'date-time' })
  endsAt!: string

  @ApiProperty({ type: 'integer', minimum: 1 })
  version!: number

  @ApiProperty({ format: 'date-time' })
  createdAt!: string

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string
}

export class InternalScheduleListQueryDto {
  @ApiProperty({ format: 'date', description: '台北日期起（含）' })
  @IsCalendarDate()
  from!: string

  @ApiProperty({ format: 'date', description: '台北日期迄（含）；區間最長 93 天' })
  @IsCalendarDate()
  to!: string
}

export class CreateInternalScheduleDto {
  @ApiProperty({ minLength: 1, maxLength: INTERNAL_SCHEDULE_TITLE_MAX, description: '名稱（去除前後空白）' })
  @Trim()
  @IsString({ message: '名稱必須是文字' })
  @MinLength(1, { message: '請輸入名稱' })
  @MaxLength(INTERNAL_SCHEDULE_TITLE_MAX, { message: `名稱不可超過 ${INTERNAL_SCHEDULE_TITLE_MAX} 字` })
  title!: string

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: INTERNAL_SCHEDULE_NOTE_MAX, description: '備註；空白視為 null' })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @IsString({ message: '備註必須是文字' })
  @MaxLength(INTERNAL_SCHEDULE_NOTE_MAX, { message: `備註不可超過 ${INTERNAL_SCHEDULE_NOTE_MAX} 字` })
  note?: string | null

  @ApiProperty({ format: 'date', description: '台北日期；可以是過去的日期' })
  @IsCalendarDate()
  date!: string

  @ApiProperty({ description: 'true 整天（忽略起訖時間）；false 需要起訖時間' })
  @IsBoolean({ message: '整天必須是 true 或 false' })
  allDay!: boolean

  @ApiPropertyOptional({ example: '09:00', description: '台北時間 HH:mm；allDay=false 時必填' })
  @IsOptional()
  @IsClockTime()
  startTime?: string

  @ApiPropertyOptional({ example: '12:00', description: '台北時間 HH:mm，必須晚於開始；allDay=false 時必填' })
  @IsOptional()
  @IsClockTime()
  endTime?: string
}

export class UpdateInternalScheduleDto {
  @ApiProperty({ type: 'integer', minimum: 1, description: '畫面載入時的版本；不一致回 409 EDIT_CONFLICT' })
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本必須是正整數' })
  expectedVersion!: number

  @ApiPropertyOptional({ minLength: 1, maxLength: INTERNAL_SCHEDULE_TITLE_MAX })
  @IsOptional()
  @Trim()
  @IsString({ message: '名稱必須是文字' })
  @MinLength(1, { message: '請輸入名稱' })
  @MaxLength(INTERNAL_SCHEDULE_TITLE_MAX, { message: `名稱不可超過 ${INTERNAL_SCHEDULE_TITLE_MAX} 字` })
  title?: string

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: INTERNAL_SCHEDULE_NOTE_MAX, description: '備註；空白或 null 清除' })
  @IsOptional()
  @TrimToNull()
  @ValidateIf((_object: unknown, value: unknown) => value !== null)
  @IsString({ message: '備註必須是文字' })
  @MaxLength(INTERNAL_SCHEDULE_NOTE_MAX, { message: `備註不可超過 ${INTERNAL_SCHEDULE_NOTE_MAX} 字` })
  note?: string | null

  @ApiPropertyOptional({ format: 'date', description: '台北日期' })
  @IsOptional()
  @IsCalendarDate()
  date?: string

  @ApiPropertyOptional({ description: '改為整天或指定時間；改為指定時間時需要起訖時間（本次送出或原本就有）' })
  @IsOptional()
  @IsBoolean({ message: '整天必須是 true 或 false' })
  allDay?: boolean

  @ApiPropertyOptional({ example: '09:00', description: '台北時間 HH:mm；整天時忽略' })
  @IsOptional()
  @IsClockTime()
  startTime?: string

  @ApiPropertyOptional({ example: '12:00', description: '台北時間 HH:mm；整天時忽略' })
  @IsOptional()
  @IsClockTime()
  endTime?: string
}

export class DeleteInternalScheduleQueryDto {
  @ApiProperty({ type: 'integer', minimum: 1, description: '畫面載入時的版本；不一致回 409 EDIT_CONFLICT' })
  @Type(() => Number)
  @IsInt({ message: '版本必須是整數' })
  @Min(1, { message: '版本必須是正整數' })
  expectedVersion!: number
}
