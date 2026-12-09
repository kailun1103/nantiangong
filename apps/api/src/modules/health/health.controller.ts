import { Controller, Get } from '@nestjs/common'
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger'
import { Public } from '../../common/auth/decorators'
import { AppError } from '../../common/errors/app-error'
import { type DataResponse, ok } from '../../common/http/responses'
import { ApiDataResponse, ApiErrorResponses } from '../../common/openapi/api-responses'
import { PrismaService } from '../../database/prisma.service'

export class LivenessDto {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok'
}

export class ReadinessDto {
  @ApiProperty({ enum: ['ok'] })
  status!: 'ok'

  @ApiProperty({ enum: ['ok'], description: '資料庫連線' })
  database!: 'ok'
}

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('live')
  @ApiOperation({ summary: '程序存活檢查' })
  @ApiDataResponse(LivenessDto)
  live(): DataResponse<LivenessDto> {
    return ok({ status: 'ok' })
  }

  @Get('ready')
  @ApiOperation({ summary: '可服務檢查（資料庫可用）' })
  @ApiDataResponse(ReadinessDto)
  @ApiErrorResponses(503)
  async ready(): Promise<DataResponse<ReadinessDto>> {
    try {
      await this.prisma.$queryRaw`SELECT 1`
    } catch (error) {
      throw new AppError('DEPENDENCY_UNAVAILABLE', { message: '資料庫暫時無法連線', cause: error })
    }
    return ok({ status: 'ok', database: 'ok' })
  }
}
