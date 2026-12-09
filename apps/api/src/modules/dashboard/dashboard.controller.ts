import { Controller, Get } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { DashboardService } from './dashboard.service'
import { DashboardDto } from './dto/dashboard.dto'

@ApiTags('dashboard')
@Controller('admin/dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  @ApiOperation({
    summary: '後台工作總覽（預約與內容摘要）',
    description: '預約與內容兩區分別查詢；單區失敗時該區 data 為 null、error 有值，整體仍回 200。',
  })
  @ApiDataResponse(DashboardDto)
  @ApiErrorResponses(401)
  async get(): Promise<DataResponse<DashboardDto>> {
    return ok(await this.dashboard.get())
  }
}
