import { Controller, Get, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { Roles } from '../../common/auth/decorators'
import { type PaginatedResponse, paginated } from '../../common/http/responses'
import { ApiErrorResponses, ApiPaginatedResponse } from '../../common/openapi/api-responses'
import { MaintenanceRunDto, MaintenanceRunQueryDto } from './dto/maintenance-run.dto'
import { MaintenanceRunsService } from './maintenance-runs.service'

// 維護紀錄（唯讀）。備份／還原只能由本機維護指令執行，網頁不提供觸發端點，也不接受指令或路徑
@ApiTags('maintenance')
@Roles('SUPERVISOR')
@Controller('admin/maintenance')
export class MaintenanceRunsController {
  constructor(private readonly runs: MaintenanceRunsService) {}

  @Get('runs')
  @ApiOperation({ summary: '最近的備份、還原與媒體匯入結果（限管理員）' })
  @ApiPaginatedResponse(MaintenanceRunDto)
  @ApiErrorResponses(400, 401, 403)
  async list(@Query() query: MaintenanceRunQueryDto): Promise<PaginatedResponse<MaintenanceRunDto>> {
    const { items, total } = await this.runs.list(query)
    return paginated(items, { page: query.page, pageSize: query.pageSize, total })
  }
}
