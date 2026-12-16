import { pipeline } from 'node:stream/promises'
import { Controller, Get, Headers, Logger, Param, Req, Res } from '@nestjs/common'
import { ApiExcludeController } from '@nestjs/swagger'
import type { Request, Response } from 'express'
import { Public } from '../../common/auth/decorators'
import { AppError } from '../../common/errors/app-error'
import { MediaAccessService } from './media-access.service'
import { isServableVariantName } from './media.constants'

// 公開圖片可被瀏覽器與共享快取保存一段時間；下架後最晚在此時間內失效
const PUBLIC_CACHE_CONTROL = 'public, max-age=3600'
// 只有管理員能看的圖片（草稿用）：只存在瀏覽器，每次使用前重新驗證權限
const PRIVATE_CACHE_CONTROL = 'private, no-cache'

// GET /media/{mediaId}/{variant}：同源圖片端點，不在 /api/v1 前綴下（app.setup.ts 已排除）。
// variant 為一般衍生圖（w400…w2400）或首頁主視覺高解析版（hero-*），權限與快取規則相同
@ApiExcludeController()
@Controller('media')
export class MediaFilesController {
  private readonly logger = new Logger(MediaFilesController.name)

  constructor(private readonly access: MediaAccessService) {}

  @Public()
  @Get(':mediaId/:variant')
  async variant(
    @Param('mediaId') mediaId: string,
    @Param('variant') variant: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if (!isServableVariantName(variant)) throw this.notFound(response)

    const result = await this.access.resolveVariant(request, mediaId, variant, ifNoneMatch)
    if (result.kind === 'not-found') throw this.notFound(response)

    response.setHeader('Cache-Control', result.publicCacheable ? PUBLIC_CACHE_CONTROL : PRIVATE_CACHE_CONTROL)
    response.setHeader('ETag', result.etag)
    if (result.kind === 'not-modified') {
      response.status(304).end()
      return
    }

    response.status(200)
    response.setHeader('Content-Type', result.mime)
    response.setHeader('Content-Length', String(result.size))
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    try {
      await pipeline(result.stream, response)
    } catch (error) {
      // 用戶端中途離開或讀檔失敗；回應已開始，只能中斷連線並記錄
      if (!response.writableEnded) response.destroy()
      if (!isClientAbort(error)) {
        this.logger.warn(`傳送圖片失敗：${mediaId}/${variant}：${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  // 不存在、未處理完成或無權限一律 404，不透露草稿圖片是否存在
  private notFound(response: Response): AppError {
    response.setHeader('Cache-Control', 'no-store')
    return new AppError('NOT_FOUND', '找不到圖片')
  }
}

function isClientAbort(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const code: unknown = Reflect.get(error, 'code')
  return code === 'ERR_STREAM_PREMATURE_CLOSE' || code === 'ECONNRESET'
}
