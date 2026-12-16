import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common'
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser } from '../../common/auth/decorators'
import { RequestId } from '../../common/http/request-id'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { uuidParamPipe } from '../booking-services/booking-validators'
import {
  CreateInternalScheduleDto,
  DeleteInternalScheduleQueryDto,
  InternalScheduleDto,
  InternalScheduleListQueryDto,
  UpdateInternalScheduleDto,
} from './dto/internal-schedule.dto'
import { InternalSchedulesService } from './internal-schedules.service'

const NOT_FOUND_MESSAGE = '找不到此內部行程'

@ApiTags('internal-schedules')
@Controller('admin/internal-schedules')
export class InternalSchedulesController {
  constructor(private readonly schedules: InternalSchedulesService) {}

  @Get()
  @ApiOperation({ summary: '內部行程列表（與日期區間有交集的行程，依開始時間排序，不分頁）' })
  @ApiDataResponse(InternalScheduleDto, { isArray: true })
  @ApiErrorResponses(400, 401)
  async list(@Query() query: InternalScheduleListQueryDto): Promise<DataResponse<InternalScheduleDto[]>> {
    return ok(await this.schedules.list(query))
  }

  @Post()
  @ApiOperation({
    summary: '新增內部行程',
    description: '整天或指定起訖時間；指定時間時起訖必填且結束晚於開始（400 fieldErrors.startTime／endTime）。可以建立在既有時段上。',
  })
  @ApiDataResponse(InternalScheduleDto, { status: 201 })
  @ApiErrorResponses(400, 401, 403)
  async create(
    @Body() dto: CreateInternalScheduleDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<InternalScheduleDto>> {
    return ok(await this.schedules.create(dto, user.id, requestId))
  }

  @Get(':id')
  @ApiOperation({ summary: '內部行程詳細' })
  @ApiDataResponse(InternalScheduleDto)
  @ApiErrorResponses(401, 404)
  async get(@Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string): Promise<DataResponse<InternalScheduleDto>> {
    return ok(await this.schedules.get(id))
  }

  @Patch(':id')
  @ApiOperation({
    summary: '修改內部行程',
    description: '需 expectedVersion（不符回 409 EDIT_CONFLICT）。改為指定時間時需要起訖時間（本次送出，或原本就是指定時間）。',
  })
  @ApiDataResponse(InternalScheduleDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async update(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Body() dto: UpdateInternalScheduleDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<InternalScheduleDto>> {
    return ok(await this.schedules.update(id, dto, user.id, requestId))
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '刪除內部行程', description: '需 expectedVersion（不符回 409 EDIT_CONFLICT）。' })
  @ApiNoContentResponse({ description: '已刪除' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async remove(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Query() query: DeleteInternalScheduleQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<void> {
    await this.schedules.remove(id, query, user.id, requestId)
  }
}
