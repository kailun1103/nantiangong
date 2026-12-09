import { ApiProperty } from '@nestjs/swagger'
import { ERROR_CODES, type ErrorCode } from '../../../common/errors/error-codes'
import { ContentKind } from '../../../generated/prisma/enums'
import { AppointmentListItemDto } from '../../appointments/dto/appointment.dto'

export class DashboardSectionErrorDto {
  @ApiProperty({ enum: ERROR_CODES, enumName: 'ErrorCode' })
  code!: ErrorCode

  @ApiProperty({ description: '給使用者閱讀的訊息' })
  message!: string
}

export class DashboardAppointmentsDto {
  @ApiProperty({ format: 'date', description: '台北今天' })
  today!: string

  @ApiProperty({ type: 'integer', minimum: 0, description: '今天（台北）時段的預約數（含所有狀態），對應列表 from=today&to=today' })
  todayCount!: number

  @ApiProperty({ type: () => AppointmentListItemDto, isArray: true, description: '今天的預約（含所有狀態，依時間，最多 20 筆）' })
  todayItems!: AppointmentListItemDto[]

  @ApiProperty({ type: 'integer', minimum: 0, description: '全部待確認數（列表 status=PENDING）' })
  pendingCount!: number

  @ApiProperty({ type: 'integer', minimum: 0, description: '待確認且等待超過 24 小時（列表 overdue=true）' })
  overdueCount!: number

  @ApiProperty({
    type: () => AppointmentListItemDto,
    isArray: true,
    description: '近期已確認：今天起尚未結束的已確認預約（依時間，最多 5 筆）',
  })
  upcomingConfirmed!: AppointmentListItemDto[]
}

export class DashboardContentItemDto {
  @ApiProperty({ format: 'uuid' })
  entryId!: string

  @ApiProperty({ enum: ContentKind, enumName: 'ContentKind' })
  kind!: ContentKind

  @ApiProperty({ description: '標題（名稱）' })
  title!: string

  @ApiProperty({ format: 'date-time', description: '送審時間或發布時間' })
  at!: string
}

export class DashboardContentDto {
  @ApiProperty({ type: 'integer', minimum: 0, description: '待審內容數' })
  pendingReviewCount!: number

  @ApiProperty({ type: () => DashboardContentItemDto, isArray: true, description: '最近送審（最多 5 筆）' })
  pendingReview!: DashboardContentItemDto[]

  @ApiProperty({ type: () => DashboardContentItemDto, isArray: true, description: '近期發布（最多 5 筆）' })
  recentPublished!: DashboardContentItemDto[]
}

// 預約與內容兩區各自成功或失敗：data 與 error 恰有一個非 null
export class DashboardAppointmentsSectionDto {
  @ApiProperty({ type: () => DashboardAppointmentsDto, nullable: true })
  data!: DashboardAppointmentsDto | null

  @ApiProperty({ type: () => DashboardSectionErrorDto, nullable: true })
  error!: DashboardSectionErrorDto | null
}

export class DashboardContentSectionDto {
  @ApiProperty({ type: () => DashboardContentDto, nullable: true })
  data!: DashboardContentDto | null

  @ApiProperty({ type: () => DashboardSectionErrorDto, nullable: true })
  error!: DashboardSectionErrorDto | null
}

export class DashboardDto {
  @ApiProperty({ format: 'date-time' })
  generatedAt!: string

  @ApiProperty({ type: () => DashboardAppointmentsSectionDto })
  appointments!: DashboardAppointmentsSectionDto

  @ApiProperty({ type: () => DashboardContentSectionDto })
  content!: DashboardContentSectionDto
}
