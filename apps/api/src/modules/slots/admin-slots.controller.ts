import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common'
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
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
  BatchCreateSlotsDto,
  BulkDeleteSlotsDto,
  CopySlotsDto,
  CreateSlotDto,
  DeleteSlotQueryDto,
  SlotBatchResultDto,
  SlotBulkDeleteResultDto,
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
    description:
      '與既有時段重疊回 409 SLOT_OVERLAP（前後相接允許）；與內部行程重疊回 409 SLOT_BLOCKED（先檢查時段重疊）；服務不存在回 400 VALIDATION_ERROR。',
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
    description: 'dryRun=true 只預覽；false 時逐項建立，與既有時段或內部行程重疊的項目跳過並逐項回報。不複製預約。',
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

  @Post('batch')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '同一天建立多個時段（快速排一天）',
    description: [
      'dryRun=true 只預覽；false 時每一項各自建立（各自的交易），失敗的項目跳過並逐項回報。',
      '項目依開始時間排序：時間不正確或已過為 INVALID；與既有時段、內部行程或本次較早的項目重疊為 CONFLICT。',
      '服務不存在回 400 VALIDATION_ERROR（fieldErrors.serviceIds）。',
    ].join(''),
  })
  @ApiDataResponse(SlotBatchResultDto)
  @ApiErrorResponses(400, 401, 403)
  async batch(
    @Body() dto: BatchCreateSlotsDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<SlotBatchResultDto>> {
    return ok(await this.slots.batchCreate(dto, user.id, requestId))
  }

  @Post('bulk-delete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '一次刪除多個時段',
    description: '每個時段各自判斷，不檢查版本；不存在（NOT_FOUND）或有預約紀錄（IN_USE）的時段略過並回報原因。',
  })
  @ApiDataResponse(SlotBulkDeleteResultDto)
  @ApiErrorResponses(400, 401, 403)
  async bulkDelete(
    @Body() dto: BulkDeleteSlotsDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<DataResponse<SlotBulkDeleteResultDto>> {
    return ok(await this.slots.bulkDelete(dto, user.id, requestId))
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
      '時間重疊回 409 SLOT_OVERLAP；移到與內部行程重疊的時間回 409 SLOT_BLOCKED（只在時間有變動時檢查）。關閉時段不影響既有預約。',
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

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: '刪除時段',
    description:
      '只有從未有預約紀錄的時段可以刪除，否則回 409 SLOT_IN_USE（可以改為關閉）；需 expectedVersion（不符回 409 EDIT_CONFLICT）。',
  })
  @ApiNoContentResponse({ description: '已刪除' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async remove(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Query() query: DeleteSlotQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
  ): Promise<void> {
    await this.slots.remove(id, query.expectedVersion, user.id, requestId)
  }
}
