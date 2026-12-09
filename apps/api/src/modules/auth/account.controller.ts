import { Body, Controller, HttpCode, HttpStatus, Patch, Post, Req, Res } from '@nestjs/common'
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import type { Request, Response } from 'express'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser, Public, RateLimit } from '../../common/auth/decorators'
import { RequestId } from '../../common/http/request-id'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { AccountService, FORGOT_PASSWORD_MESSAGE } from './account.service'
import {
  AcceptedMessageDto,
  AcceptInviteDto,
  ChangePasswordDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  UpdateProfileDto,
} from './dto/account.dto'
import { AuthUserDto } from './dto/auth.dto'

// 本人帳號端點（與登入核心共用 /auth 前綴）。公開表單都需要 CSRF token 與同源 Origin，並套用 public 限流
@ApiTags('auth')
@Controller('auth')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Public()
  @RateLimit('public')
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: '申請重設密碼（不論帳號是否存在都回相同訊息）' })
  @ApiDataResponse(AcceptedMessageDto, { status: 202 })
  @ApiErrorResponses(400, 403, 429)
  forgotPassword(@Body() dto: ForgotPasswordDto, @RequestId() requestId: string): DataResponse<AcceptedMessageDto> {
    this.account.requestPasswordReset(dto.email, requestId)
    return ok({ message: FORGOT_PASSWORD_MESSAGE })
  }

  @Public()
  @RateLimit('public')
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '以重設連結設定新密碼（成功後所有登入失效）' })
  @ApiNoContentResponse({ description: '已設定新密碼，請重新登入' })
  @ApiErrorResponses(400, 403, 429)
  async resetPassword(@Body() dto: ResetPasswordDto, @RequestId() requestId: string): Promise<void> {
    await this.account.resetPassword(dto, requestId)
  }

  @Public()
  @RateLimit('public')
  @Post('accept-invite')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '接受邀請並設定初始密碼（帳號改為啟用）' })
  @ApiNoContentResponse({ description: '帳號已啟用，請以新密碼登入' })
  @ApiErrorResponses(400, 403, 429)
  async acceptInvite(@Body() dto: AcceptInviteDto, @RequestId() requestId: string): Promise<void> {
    await this.account.acceptInvite(dto, requestId)
  }

  @RateLimit('login')
  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '本人變更密碼（成功後所有登入失效，需重新登入）' })
  @ApiNoContentResponse({ description: '已變更密碼並登出' })
  @ApiErrorResponses(400, 401, 403, 429)
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @RequestId() requestId: string,
  ): Promise<void> {
    await this.account.changePassword(user, dto, request, response, requestId)
  }

  @Patch('me')
  @ApiOperation({ summary: '本人修改顯示名稱' })
  @ApiDataResponse(AuthUserDto)
  @ApiErrorResponses(400, 401, 403)
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
    @RequestId() requestId: string,
  ): Promise<DataResponse<AuthUserDto>> {
    return ok(await this.account.updateProfile(user, dto, requestId))
  }
}
