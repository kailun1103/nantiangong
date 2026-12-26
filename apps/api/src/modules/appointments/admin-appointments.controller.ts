import { Body, Controller, Get, Param, Patch, Query, Res } from '@nestjs/common'
import { ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger'
import type { Response } from 'express'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser, Roles } from '../../common/auth/decorators'
import { RequestId } from '../../common/http/request-id'
import { type DataResponse, type PaginatedResponse, ok, paginated } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses, ApiPaginatedResponse } from '../../common/openapi/api-responses'
import { uuidParamPipe } from '../booking-services/booking-validators'
import { AppointmentAdminService } from './appointment-admin.service'
import { AppointmentRetentionService } from './appointment-retention.service'
import {
  AppointmentDetailDto,
  AppointmentFilterQueryDto,
  AppointmentListItemDto,
  AppointmentLogDto,
  EraseAppointmentDto,
  EXPORT_ROW_LIMIT,
  RescheduleAppointmentDto,
  UpdateAppointmentNotesDto,
  UpdateAppointmentStatusDto,
} from './dto/appointment.dto'

const NOT_FOUND_MESSAGE = '找不到此預約'

@ApiTags('appointments')
@Controller('admin/appointments')
export class AdminAppointmentsController {
  constructor(
    private readonly admin: AppointmentAdminService,
    private readonly retention: AppointmentRetentionService,
  ) {}

  @Get()
  @ApiOperation({ summary: '預約列表（日期區間、狀態、服務、關鍵字、等待逾 24 小時、排序、分頁）' })
  @ApiPaginatedResponse(AppointmentListItemDto)
  @ApiErrorResponses(400, 401)
  async list(@Query() query: AppointmentFilterQueryDto): Promise<PaginatedResponse<AppointmentListItemDto>> {
    const result = await this.admin.list(query)
    return paginated(result.items, { page: query.page, pageSize: query.pageSize, total: result.total })
  }

  // 放在 :id 之前，避免被當成 id
  @Get('export.csv')
  @Roles('SUPERVISOR')
  @ApiOperation({
    summary: '依目前篩選匯出 CSV（限管理員）',
    description: `使用與列表相同的篩選與排序（忽略分頁）；最多 ${EXPORT_ROW_LIMIT} 筆，超過回 400 VALIDATION_ERROR。UTF-8（含 BOM）、CRLF。`,
  })
  @ApiProduces('text/csv')
  @ApiOkResponse({ description: 'CSV 檔案', content: { 'text/csv': { schema: { type: 'string' } } } })
  @ApiErrorResponses(400, 401, 403)
  async exportCsv(
    @Query() query: AppointmentFilterQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @RequestId() requestId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const result = await this.admin.exportCsv(query, user.id, requestId)
    response.setHeader('Content-Type', 'text/csv; charset=utf-8')
    response.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`)
    return result.content
  }

  @Get(':id')
  @ApiOperation({ summary: '預約詳細' })
  @ApiDataResponse(AppointmentDetailDto)
  @ApiErrorResponses(401, 404)
  async get(@Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string): Promise<DataResponse<AppointmentDetailDto>> {
    return ok(await this.admin.get(id))
  }

  @Get(':id/logs')
  @ApiOperation({ summary: '預約操作紀錄（時間軸，依時間由舊到新）' })
  @ApiDataResponse(AppointmentLogDto, { isArray: true })
  @ApiErrorResponses(401, 404)
  async logs(@Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string): Promise<DataResponse<AppointmentLogDto[]>> {
    return ok(await this.admin.logs(id))
  }

  @Patch(':id/status')
  @ApiOperation({
    summary: '變更狀態（確認、不受理、取消、完成）',
    description:
      '需 expectedVersion（不符回 409 EDIT_CONFLICT）；不允許的轉換回 409 INVALID_TRANSITION；取消／不受理需原因（400 fieldErrors.reason）。',
  })
  @ApiDataResponse(AppointmentDetailDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async updateStatus(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Body() dto: UpdateAppointmentStatusDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DataResponse<AppointmentDetailDto>> {
    return ok(await this.admin.updateStatus(id, dto, user.id))
  }

  @Patch(':id/reschedule')
  @ApiOperation({
    summary: '改期（重新選服務與時段，改期後待確認）',
    description:
      '新時段額滿回 409 SLOT_FULL、關閉／已開始／不提供此服務回 409 SLOT_CLOSED、換成未開放的服務回 409 SERVICE_UNAVAILABLE；失敗時原預約不變。',
  })
  @ApiDataResponse(AppointmentDetailDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async reschedule(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Body() dto: RescheduleAppointmentDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DataResponse<AppointmentDetailDto>> {
    return ok(await this.admin.reschedule(id, dto, user.id))
  }

  @Patch(':id/erase')
  @Roles('SUPERVISOR')
  @ApiOperation({
    summary: '刪除個人資料（限管理員，無法復原）',
    description:
      '清除姓名、電話、LINE ID、備註與操作原因，保留服務、時間與狀態供統計。待確認或已確認的預約回 409 INVALID_TRANSITION，需先取消、不受理或完成。',
  })
  @ApiDataResponse(AppointmentDetailDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async erase(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Body() dto: EraseAppointmentDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DataResponse<AppointmentDetailDto>> {
    await this.retention.erase(id, dto.expectedVersion, user.id)
    return ok(await this.admin.get(id))
  }

  @Patch(':id/notes')
  @ApiOperation({ summary: '更新內部備註' })
  @ApiDataResponse(AppointmentDetailDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async updateNotes(
    @Param('id', uuidParamPipe(NOT_FOUND_MESSAGE)) id: string,
    @Body() dto: UpdateAppointmentNotesDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DataResponse<AppointmentDetailDto>> {
    return ok(await this.admin.updateNotes(id, dto, user.id))
  }
}
