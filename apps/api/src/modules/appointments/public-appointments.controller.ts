import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger'
import { Public, RateLimit, SkipCsrf } from '../../common/auth/decorators'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { AppointmentsService } from './appointments.service'
import { AppointmentReceiptDto, CreateAppointmentDto, IDEMPOTENCY_KEY_HEADER } from './dto/appointment.dto'

@ApiTags('appointments')
@Public()
@Controller('appointments')
export class PublicAppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Post()
  @SkipCsrf()
  @RateLimit('public')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: '公開：建立預約申請（待宮方確認）',
    description: [
      '必須帶 Idempotency-Key（UUID）。網路重試沿用同一 key：相同內容回同一回執、不重複占名額；',
      '同 key 不同內容回 409 IDEMPOTENCY_CONFLICT。',
      '其他錯誤：400 VALIDATION_ERROR（fieldErrors）／BAD_REQUEST（缺 key）、409 SLOT_FULL、SLOT_CLOSED（時段關閉、',
      '不在窗口內、不提供此服務或不存在）、SERVICE_UNAVAILABLE（服務未發布或預約關閉）、429 RATE_LIMITED。',
    ].join(''),
  })
  @ApiHeader({ name: IDEMPOTENCY_KEY_HEADER, required: true, description: '同一次提交的 UUID', schema: { type: 'string', format: 'uuid' } })
  @ApiDataResponse(AppointmentReceiptDto, { status: 201 })
  @ApiErrorResponses(400, 403, 409, 429)
  async create(
    @Body() dto: CreateAppointmentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<DataResponse<AppointmentReceiptDto>> {
    return ok(await this.appointments.createPublic(dto, idempotencyKey))
  }
}
