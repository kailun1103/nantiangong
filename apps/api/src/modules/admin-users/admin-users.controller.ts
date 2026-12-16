import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common'
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser, RateLimit, Roles } from '../../common/auth/decorators'
import { RequestId } from '../../common/http/request-id'
import { type DataResponse, ok, type PaginatedResponse, paginated } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses, ApiPaginatedResponse } from '../../common/openapi/api-responses'
import { AdminUsersService } from './admin-users.service'
import { AdminUserDto, AdminUserListQueryDto, InviteAdminUserDto, UpdateAdminUserDto } from './dto/admin-users.dto'

// 帳號管理（全部限管理員 SUPERVISOR）。寄信失敗時回 502 MAIL_DELIVERY_FAILED，資料已保存，可重送
@ApiTags('admin-users')
@Roles('SUPERVISOR')
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly users: AdminUsersService) {}

  @Get()
  @ApiOperation({ summary: '帳號列表（篩選、分頁、邀請狀態與寄送結果）' })
  @ApiPaginatedResponse(AdminUserDto)
  @ApiErrorResponses(400, 401, 403)
  async list(@Query() query: AdminUserListQueryDto): Promise<PaginatedResponse<AdminUserDto>> {
    const { items, total } = await this.users.list(query)
    return paginated(items, { page: query.page, pageSize: query.pageSize, total })
  }

  @Get(':id')
  @ApiOperation({ summary: '單一帳號' })
  @ApiDataResponse(AdminUserDto)
  @ApiErrorResponses(401, 403, 404)
  async get(@Param('id') id: string): Promise<DataResponse<AdminUserDto>> {
    return ok(await this.users.get(id))
  }

  @RateLimit('public')
  @Post()
  @ApiOperation({ summary: '邀請管理員（省略 role 時為 SUPERVISOR 管理員；寄信失敗回 502，帳號仍保留為邀請中）' })
  @ApiDataResponse(AdminUserDto, { status: 201 })
  @ApiErrorResponses(400, 401, 403, 409, 429)
  async invite(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: InviteAdminUserDto,
    @RequestId() requestId: string,
  ): Promise<DataResponse<AdminUserDto>> {
    return ok(await this.users.invite(actor, dto, requestId))
  }

  @Patch(':id')
  @ApiOperation({ summary: '修改顯示名稱／角色／狀態（角色或狀態變更會立即撤銷該帳號登入）' })
  @ApiDataResponse(AdminUserDto)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: UpdateAdminUserDto,
    @RequestId() requestId: string,
  ): Promise<DataResponse<AdminUserDto>> {
    return ok(await this.users.update(actor, id, dto, requestId))
  }

  @RateLimit('public')
  @Post(':id/resend-invite')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '重新寄送邀請（舊連結失效；寄信失敗回 502）' })
  @ApiDataResponse(AdminUserDto)
  @ApiErrorResponses(401, 403, 404, 409, 429)
  async resendInvite(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @RequestId() requestId: string,
  ): Promise<DataResponse<AdminUserDto>> {
    return ok(await this.users.resendInvite(actor, id, requestId))
  }

  @Post(':id/revoke-sessions')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '撤銷該帳號所有登入' })
  @ApiNoContentResponse({ description: '已撤銷' })
  @ApiErrorResponses(401, 403, 404)
  async revokeSessions(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id') id: string,
    @RequestId() requestId: string,
  ): Promise<void> {
    await this.users.revokeSessions(actor, id, requestId)
  }
}
