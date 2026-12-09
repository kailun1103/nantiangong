import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common'
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import type { Request, Response } from 'express'
import type { AuthenticatedUser } from '../../common/auth/authenticated-user'
import { CurrentUser, Public, RateLimit } from '../../common/auth/decorators'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { AuthService, toAuthUserDto } from './auth.service'
import { AuthUserDto, CsrfTokenDto, LoginDto, LoginResultDto } from './dto/auth.dto'

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('csrf')
  @ApiOperation({ summary: '取得綁定目前 session 的 CSRF token' })
  @ApiDataResponse(CsrfTokenDto)
  getCsrfToken(@Req() request: Request): DataResponse<CsrfTokenDto> {
    return ok({ token: this.auth.ensureCsrfToken(request) })
  }

  @Public()
  @RateLimit('login')
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: '管理員登入（需 X-CSRF-Token）' })
  @ApiDataResponse(LoginResultDto)
  @ApiErrorResponses(400, 401, 403, 429)
  async login(@Req() request: Request, @Body() dto: LoginDto): Promise<DataResponse<LoginResultDto>> {
    return ok(await this.auth.login(request, dto))
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '登出目前裝置' })
  @ApiNoContentResponse({ description: '已登出' })
  @ApiErrorResponses(403)
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
    await this.auth.logout(request, response)
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: '登出所有裝置（使所有既有 session 失效）' })
  @ApiNoContentResponse({ description: '已登出所有裝置' })
  @ApiErrorResponses(401, 403)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutAll(user, request, response)
  }

  @Get('me')
  @ApiOperation({ summary: '目前登入的管理員' })
  @ApiDataResponse(AuthUserDto)
  @ApiErrorResponses(401)
  me(@CurrentUser() user: AuthenticatedUser): DataResponse<AuthUserDto> {
    return ok(toAuthUserDto(user))
  }
}
