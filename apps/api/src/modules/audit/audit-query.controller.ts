import { Controller, Get, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser } from '../../common/auth/decorators'
import { type DataResponse, ok, type PaginatedResponse, paginated } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses, ApiPaginatedResponse } from '../../common/openapi/api-responses'
import { AuditQueryService } from './audit-query.service'
import { AuditActorDto, AuditLogDto, AuditLogQueryDto } from './dto/audit-log.dto'

// 操作紀錄（唯讀，沒有編輯／刪除端點）。一般管理員只看預約、時段、預約服務、內容、媒體；主管看全部
@ApiTags('audit')
@Controller('admin/audit-logs')
export class AuditQueryController {
  constructor(private readonly audits: AuditQueryService) {}

  @Get()
  @ApiOperation({ summary: '查詢操作紀錄（含預約時間軸），依類型、對象、操作者、台北日期篩選' })
  @ApiPaginatedResponse(AuditLogDto)
  @ApiErrorResponses(400, 401, 403)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: AuditLogQueryDto,
  ): Promise<PaginatedResponse<AuditLogDto>> {
    const { items, total } = await this.audits.list(user, query)
    return paginated(items, { page: query.page, pageSize: query.pageSize, total })
  }

  @Get('actors')
  @ApiOperation({ summary: '可篩選的操作者（出現在可見紀錄中的帳號）' })
  @ApiDataResponse(AuditActorDto, { isArray: true })
  @ApiErrorResponses(401)
  async actors(@CurrentUser() user: AuthenticatedUser): Promise<DataResponse<AuditActorDto[]>> {
    return ok(await this.audits.actors(user))
  }
}
