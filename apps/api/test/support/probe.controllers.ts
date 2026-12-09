import { Body, Controller, Get, Param, Post } from '@nestjs/common'
import { Type } from 'class-transformer'
import { IsString, MinLength, ValidateNested } from 'class-validator'
import type { AuthenticatedUser } from '../../src/common/auth/authenticated-user'
import { CurrentUser, Public, Roles, SkipCsrf } from '../../src/common/auth/decorators'
import { type DataResponse, ok } from '../../src/common/http/responses'

// 只在整合測試註冊的端點，用來驗證全域 guard、驗證與錯誤格式

class ContactProbeDto {
  @IsString({ message: '請輸入電話' })
  @MinLength(8, { message: '電話至少 8 碼' })
  phone!: string
}

export class EchoProbeDto {
  @IsString({ message: '請輸入姓名' })
  name!: string

  @ValidateNested()
  @Type(() => ContactProbeDto)
  contact!: ContactProbeDto
}

@Controller('test-probe')
export class ProbeController {
  @Roles('SUPERVISOR')
  @Get('supervisor')
  supervisorOnly(@CurrentUser() user: AuthenticatedUser): DataResponse<{ id: string }> {
    return ok({ id: user.id })
  }

  @Post('echo')
  echo(@Body() body: EchoProbeDto): DataResponse<EchoProbeDto> {
    return ok(body)
  }

  @Public()
  @SkipCsrf()
  @Post('public')
  publicSubmit(@Body() body: EchoProbeDto): DataResponse<{ name: string }> {
    return ok({ name: body.name })
  }

  @Public()
  @Get('boom')
  boom(): never {
    throw new Error('SELECT secret FROM admin_users')
  }
}

@Controller('media')
export class MediaProbeController {
  @Public()
  @Get(':id/:variant')
  variant(@Param('id') id: string, @Param('variant') variant: string): { id: string; variant: string } {
    return { id, variant }
  }
}
