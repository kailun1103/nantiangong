import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator'
import { PaginationQueryDto } from '../../../common/http/pagination.dto'
import { AUDIT_CATEGORIES, type AuditCategory } from '../audit-categories'

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

// 操作紀錄查詢：類型、對象、操作者、日期（台北曆日，含起訖兩天）
export class AuditLogQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: AUDIT_CATEGORIES, enumName: 'AuditCategory', description: '紀錄類型' })
  @IsOptional()
  @IsIn(AUDIT_CATEGORIES, { message: '紀錄類型不正確' })
  category?: AuditCategory

  @ApiPropertyOptional({ description: '對象種類，例如 appointment、content_entry', maxLength: 64 })
  @IsOptional()
  @IsString({ message: '對象種類格式不正確' })
  @Matches(/^[a-z][a-z0-9_.-]{0,63}$/, { message: '對象種類格式不正確' })
  resourceType?: string

  @ApiPropertyOptional({ description: '對象 ID', maxLength: 128 })
  @IsOptional()
  @IsString({ message: '對象 ID 格式不正確' })
  @MaxLength(128, { message: '對象 ID 過長' })
  @Matches(/^[A-Za-z0-9_.:-]+$/, { message: '對象 ID 格式不正確' })
  resourceId?: string

  @ApiPropertyOptional({ description: '操作者帳號 ID；system 代表系統或民眾（沒有後台操作者）' })
  @IsOptional()
  @IsString({ message: '操作者格式不正確' })
  @Matches(/^(system|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/, {
    message: '操作者格式不正確',
  })
  actorId?: string

  @ApiPropertyOptional({ format: 'date', description: '起日（台北，YYYY-MM-DD，含當日）' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: '日期格式必須是 YYYY-MM-DD' })
  dateFrom?: string

  @ApiPropertyOptional({ format: 'date', description: '迄日（台北，YYYY-MM-DD，含當日）' })
  @IsOptional()
  @Matches(DATE_PATTERN, { message: '日期格式必須是 YYYY-MM-DD' })
  dateTo?: string
}

export class AuditActorDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  displayName!: string
}

export class AuditLogDto {
  @ApiProperty({ description: '紀錄 ID（與 source 一起唯一）' })
  id!: string

  @ApiProperty({ enum: ['audit', 'appointment_log'], description: 'audit：操作稽核；appointment_log：預約時間軸' })
  source!: 'audit' | 'appointment_log'

  @ApiProperty({ enum: AUDIT_CATEGORIES, enumName: 'AuditCategory' })
  category!: AuditCategory

  @ApiProperty({ description: '對象種類，例如 appointment、content_entry、media_asset' })
  resourceType!: string

  @ApiProperty({ type: String, nullable: true })
  resourceId!: string | null

  @ApiProperty({ description: '動作，例如 content.published、appointment.rescheduled' })
  action!: string

  @ApiProperty({ type: () => AuditActorDto, nullable: true, description: '後台操作者；系統或民眾操作為 null' })
  actor!: AuditActorDto | null

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    description: '變更欄位與必要差異（已剔除密碼、Token、Cookie 等敏感資料）',
  })
  changes!: Record<string, unknown> | null

  @ApiProperty({ type: String, nullable: true })
  requestId!: string | null

  @ApiProperty({ format: 'date-time' })
  createdAt!: string
}
