import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser } from '../../common/auth/decorators'
import { RequestId } from '../../common/http/request-id'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { uuidParamPipe } from '../booking-services/booking-validators'
import {
  AdminSlotDetailDto,
  AdminSlotDto,
  AdminSlotListQueryDto,
  CopySlotsDto,
  CreateSlotDto,
  SlotCopyResultDto,
  UpdateSlotDto,
} from './dto/slot.dto'
import { SlotsService } from './slots.service'

const NOT_FOUND_MESSAGE = '找不到此時段'

@ApiTags('slots')
@Controller('admin/slots')
export class AdminSlotsController {
  constructor(private readonly slots: SlotsService) {}

  @Get()
  @ApiOperation({ summary: '後台時段列表（日期區間，依開始時間排序，不分頁）' })
  @ApiDataResponse(AdminSlotDto, { isArray: true })
  @ApiErrorResponses(400, 401)
  async list(@Query() query: AdminSlotListQueryDto): Promise<DataResponse<AdminSlotDto[]>> {
    return ok(await this.slots.listAdmin(query))
  }

  @Post()
  @ApiOperation({
    summary: '新增時段',
    description: '與既有時段重疊回 409 SLOT_OVERLAP（前後相接允許）；服務不存在回 400 VALIDATION_ERROR。',
  })
  @ApiDataResponse(AdminSlotDetailDto, { status: 201 })
  @ApiErrorResponses(400, 401, 403, 409)
  async create(
    @Body() dto: CreateSlotDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<AdminSlotDetailDto>> {
    return ok(await this.slots.create(dto, user.id, requestId))
  }

  @Post('copy')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '將選定時段的設定複製到多個日期',
    description: 'dryRun=true 只預覽；false 時逐項建立，衝突的項目跳過並逐項回報。不複製預約。',
  })
  @ApiDataResponse(SlotCopyResultDto)
  @ApiErrorResponses(400, 401, 403)
  async copy(
    @Body() dto: CopySlotsDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<SlotCopyResultDto>> {
    return ok(await this.slots.copy(dto, user.id, requestId))
  }

  @Get(':id')
  @ApiOperation({ summary: '時段詳細與目前使用情況（含有效預約）' })
  @ApiDataResponse(AdminSlotDetailDto)
  @ApiErrorResponses(401, 404)
  async get(@Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string): Promise<DataResponse<AdminSlotDetailDto>> {
    return ok(await this.slots.getAdmin(id))
  }

  @Patch(':id')
  @ApiOperation({
    summary: '修改時段（名額、開關、接受服務、內部說明、時間）',
    description: [
      '需 expectedVersion（不符回 409 EDIT_CONFLICT）。',
      '已有預約紀錄時不可改時間（400 VALIDATION_ERROR，fieldErrors.startTime）；',
      '名額低於有效預約數（400，fieldErrors.capacity）；移除仍有有效預約的服務（400，fieldErrors.serviceIds，訊息列出預約編號）；',
      '時間重疊回 409 SLOT_OVERLAP。關閉時段不影響既有預約。',
    ].join(''),
  })
  @ApiDataResponse(AdminSlotDetailDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async update(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Body() dto: UpdateSlotDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<AdminSlotDetailDto>> {
    return ok(await this.slots.update(id, dto, user.id, requestId))
  }
}
