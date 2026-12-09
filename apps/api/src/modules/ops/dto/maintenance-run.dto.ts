import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import { IsEnum, IsOptional } from 'class-validator'
import { PaginationQueryDto } from '../../../common/http/pagination.dto'
import { MaintenanceKind, MaintenanceStatus } from '../../../generated/prisma/enums'

// 只接受種類與狀態篩選；不接受任何指令或檔案路徑
export class MaintenanceRunQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: MaintenanceKind, enumName: 'MaintenanceKind', description: '作業種類' })
  @IsOptional()
  @IsEnum(MaintenanceKind, { message: '作業種類不正確' })
  kind?: MaintenanceKind

  @ApiPropertyOptional({ enum: MaintenanceStatus, enumName: 'MaintenanceStatus', description: '作業結果' })
  @IsOptional()
  @IsEnum(MaintenanceStatus, { message: '作業狀態不正確' })
  status?: MaintenanceStatus
}

export class MaintenanceRunUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty()
  displayName!: string
}

export class MaintenanceRunDto {
  @ApiProperty({ format: 'uuid' })
  id!: string

  @ApiProperty({ enum: MaintenanceKind, enumName: 'MaintenanceKind' })
  kind!: MaintenanceKind

  @ApiProperty({ enum: MaintenanceStatus, enumName: 'MaintenanceStatus' })
  status!: MaintenanceStatus

  @ApiProperty({ description: '紀錄為執行中，但已沒有程序持有維護鎖（作業中斷）' })
  interrupted!: boolean

  @ApiProperty({ format: 'date-time' })
  startedAt!: string

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  finishedAt!: string | null

  @ApiProperty({ type: 'integer', nullable: true, description: '耗時（毫秒）' })
  durationMs!: number | null

  @ApiProperty({ type: String, nullable: true, description: '備份資料夾名稱（備份：產生的資料夾；還原：來源資料夾）' })
  backupName!: string | null

  @ApiProperty({ type: String, nullable: true, description: '備份資料夾位置（相對專案根目錄），供還原指令使用' })
  backupPath!: string | null

  @ApiProperty({ description: '是否為可用備份：備份成功、manifest 仍在且沒有未完成標記（還原前仍會逐檔校驗）' })
  usable!: boolean

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    nullable: true,
    description: '結果摘要（筆數、檔案數、版本等）；不含連線資訊或憑證',
  })
  summary!: Record<string, unknown> | null

  @ApiProperty({ type: String, nullable: true, description: '失敗原因' })
  errorMessage!: string | null

  @ApiProperty({ description: '發起者（本機指令的作業系統使用者）' })
  initiatedBy!: string

  @ApiProperty({ type: () => MaintenanceRunUserDto, nullable: true })
  initiatedByUser!: MaintenanceRunUserDto | null
}
