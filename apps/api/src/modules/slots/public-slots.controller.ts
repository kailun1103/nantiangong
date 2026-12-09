import { Controller, Get, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { Public } from '../../common/auth/decorators'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { PublicSlotsDto, PublicSlotsQueryDto } from './dto/slot.dto'
import { SlotsService } from './slots.service'

@ApiTags('slots')
@Public()
@Controller('slots')
export class PublicSlotsController {
  constructor(private readonly slots: SlotsService) {}

  @Get()
  @ApiOperation({
    summary: '公開：某服務在預約窗口內的時段與剩餘名額',
    description:
      '只回窗口內、尚未開始、接受該服務的時段；不含申請人資料。服務不存在回 404；未發布或預約關閉回 409 SERVICE_UNAVAILABLE。',
  })
  @ApiDataResponse(PublicSlotsDto)
  @ApiErrorResponses(400, 404, 409)
  async list(@Query() query: PublicSlotsQueryDto): Promise<DataResponse<PublicSlotsDto>> {
    return ok(await this.slots.listPublic(query))
  }
}
