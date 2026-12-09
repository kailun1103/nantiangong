import { Controller, Get, Header, Param } from '@nestjs/common'
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger'
import { Public } from '../../common/auth/decorators'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { ContentPublicService } from './content-public.service'
import {
  PublicDeitiesDto,
  PublicEventDetailDto,
  PublicEventListDto,
  PublicPriestDto,
  PublicServiceDetailDto,
  PublicServiceSummaryDto,
  PublicSiteDto,
} from './dto/public.dto'

// 官網公開內容：只讀已發布版本，未發布或已下架回 404；回應 no-store，發布後下一個請求即生效
@ApiTags('public-content')
@Public()
@Controller('public')
export class ContentPublicController {
  constructor(private readonly content: ContentPublicService) {}

  @Get('site')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '官網共用資料：已發布的首頁、宮廟、網站資訊聚合（含衍生的完整地址、地圖連結、tel 連結、主祀神明）' })
  @ApiDataResponse(PublicSiteDto)
  @ApiErrorResponses(404)
  async site(): Promise<DataResponse<PublicSiteDto>> {
    return ok(await this.content.site())
  }

  @Get('services')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '已發布服務（依公開順序），含預約狀態' })
  @ApiDataResponse(PublicServiceSummaryDto, { isArray: true })
  async services(): Promise<DataResponse<PublicServiceSummaryDto[]>> {
    return ok(await this.content.services())
  }

  @Get('services/:slug')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '已發布服務詳細' })
  @ApiParam({ name: 'slug', type: 'string' })
  @ApiDataResponse(PublicServiceDetailDto)
  @ApiErrorResponses(404)
  async service(@Param('slug') slug: string): Promise<DataResponse<PublicServiceDetailDto>> {
    return ok(await this.content.service(slug))
  }

  @Get('events')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '已發布活動，依台北現在時間分為即將舉行與已結束' })
  @ApiDataResponse(PublicEventListDto)
  async events(): Promise<DataResponse<PublicEventListDto>> {
    return ok(await this.content.events())
  }

  @Get('events/:slug')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '已發布活動詳細' })
  @ApiParam({ name: 'slug', type: 'string' })
  @ApiDataResponse(PublicEventDetailDto)
  @ApiErrorResponses(404)
  async event(@Param('slug') slug: string): Promise<DataResponse<PublicEventDetailDto>> {
    return ok(await this.content.event(slug))
  }

  @Get('deities')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '已發布神明，依分類（主祀、陪祀、護法）與順序' })
  @ApiDataResponse(PublicDeitiesDto)
  async deities(): Promise<DataResponse<PublicDeitiesDto>> {
    return ok(await this.content.deities())
  }

  @Get('priests')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: '已發布道長，依順序' })
  @ApiDataResponse(PublicPriestDto, { isArray: true })
  async priests(): Promise<DataResponse<PublicPriestDto[]>> {
    return ok(await this.content.priests())
  }
}
