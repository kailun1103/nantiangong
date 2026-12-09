import { Body, Controller, Get, Param, Patch } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser } from '../../common/auth/decorators'
import { RequestId } from '../../common/http/request-id'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { BookingServicesService } from './booking-services.service'
import { uuidParamPipe } from './booking-validators'
import { BookingServiceDto, UpdateBookingServiceDto } from './dto/booking-service.dto'

const NOT_FOUND_MESSAGE = '找不到此預約服務'

@ApiTags('booking-services')
@Controller('admin/booking-services')
export class BookingServicesController {
  constructor(private readonly services: BookingServicesService) {}

  @Get()
  @ApiOperation({ summary: '預約服務設定列表（含未發布、停用、封存的服務）' })
  @ApiDataResponse(BookingServiceDto, { isArray: true })
  @ApiErrorResponses(401)
  async list(): Promise<DataResponse<BookingServiceDto[]>> {
    return ok(await this.services.list())
  }

  @Get(':id')
  @ApiOperation({ summary: '單一預約服務設定' })
  @ApiDataResponse(BookingServiceDto)
  @ApiErrorResponses(401, 404)
  async get(@Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string): Promise<DataResponse<BookingServiceDto>> {
    return ok(await this.services.get(id))
  }

  @Patch(':id')
  @ApiOperation({
    summary: '修改預約政策（預約開關、特殊日期）',
    description: '與內容草稿／發布分開；需 expectedVersion，版本不符回 409 EDIT_CONFLICT。關閉預約只停止新申請，不影響既有預約。',
  })
  @ApiDataResponse(BookingServiceDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async update(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Body() dto: UpdateBookingServiceDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<BookingServiceDto>> {
    return ok(await this.services.update(id, dto, user.id, requestId))
  }
}
