import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { Injectable, Logger } from '@nestjs/common'
import sharp from 'sharp'
import { AppError } from '../../../common/errors/app-error'
import { AppConfig } from '../../../config/app-config'
import { HERO_WEBP_QUALITY } from '../../content/public-image'
import type { HeroVariantSpec } from '../hero/hero-variant-plan'
import {
  ACCEPTED_FORMATS,
  isAcceptedFormat,
  MEDIA_VARIANT_LONG_EDGE,
  MEDIA_VARIANTS,
  type AcceptedFormat,
  type MediaVariantName,
  WEBP_QUALITY,
} from '../media.constants'
import { MediaStorage } from '../storage/media-storage'
import { Semaphore } from './semaphore'

// 關閉 libvips 快取：大圖逐張處理時不保留解碼結果；也避免 Windows 上快取的檔案控制代碼讓原檔無法刪除
sharp.cache(false)

export interface ProbedImage {
  format: AcceptedFormat
  mime: string
  extension: string
  // 已依 EXIF 方向轉正的尺寸
  width: number
  height: number
}

export interface GeneratedVariant {
  variant: MediaVariantName
  stagingPath: string
  width: number
  height: number
  bytes: number
}

// 首頁主視覺高解析版（hero-*）的暫存結果
export interface GeneratedHeroVariant extends Omit<GeneratedVariant, 'variant'> {
  variant: string
}

// 處理失敗（非輸入問題）：資產標為 FAILED，可重試
export class MediaProcessingError extends Error {
  constructor(
    readonly userMessage: string,
    options?: { cause?: unknown },
  ) {
    super(userMessage, options)
    this.name = 'MediaProcessingError'
  }
}

function nodeErrorCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined
  const code: unknown = Reflect.get(error, 'code')
  return typeof code === 'string' ? code : undefined
}

// 圖片驗證與衍生圖產生（Sharp）。所有解碼都經過併發上限，避免多張大圖同時進記憶體
@Injectable()
export class MediaProcessorService {
  private readonly logger = new Logger(MediaProcessorService.name)
  private readonly limiter: Semaphore

  constructor(
    private readonly config: AppConfig,
    private readonly storage: MediaStorage,
  ) {
    this.limiter = new Semaphore(config.media.processConcurrency)
  }

  // 串流計算 SHA-256，不把整個檔案讀進記憶體
  async sha256File(path: string): Promise<string> {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
    return hash.digest('hex')
  }

  // 讀取檔頭判斷實際格式與像素；不是 JPEG／PNG／WebP、像素超限都拒絕
  async probe(path: string): Promise<ProbedImage> {
    let metadata: sharp.Metadata
    try {
      metadata = await sharp(path, { failOn: 'error', limitInputPixels: false }).metadata()
    } catch (error) {
      this.logger.debug(`無法讀取圖片檔頭：${String(error)}`)
      throw new AppError('UNSUPPORTED_MEDIA_TYPE', '無法辨識的檔案，只接受 JPEG、PNG、WebP 圖片')
    }
    if (!isAcceptedFormat(metadata.format)) {
      throw new AppError('UNSUPPORTED_MEDIA_TYPE', `不支援的圖片格式（${metadata.format}），只接受 JPEG、PNG、WebP`)
    }
    const pixels = metadata.width * metadata.height
    if (!Number.isFinite(pixels) || pixels <= 0) {
      throw AppError.validation({ file: ['圖片尺寸不正確，無法處理'] }, '圖片尺寸不正確')
    }
    if (pixels > this.config.media.maxPixels) {
      const megapixels = (this.config.media.maxPixels / 1_000_000).toFixed(0)
      throw new AppError('PAYLOAD_TOO_LARGE', `圖片像素 ${metadata.width}×${metadata.height} 超過上限（${megapixels} 百萬像素）`)
    }
    const format = metadata.format
    return {
      format,
      mime: ACCEPTED_FORMATS[format].mime,
      extension: ACCEPTED_FORMATS[format].extension,
      width: metadata.autoOrient.width,
      height: metadata.autoOrient.height,
    }
  }

  // 完整解碼一次（縮成小圖、不保留結果），確認檔案沒有截斷或損壞
  async verifyDecodable(path: string): Promise<void> {
    await this.limiter.run(async () => {
      try {
        await this.pipeline(path).resize({ width: 64, height: 64, fit: 'inside' }).raw().toBuffer()
      } catch (error) {
        this.logger.debug(`圖片解碼失敗：${String(error)}`)
        throw AppError.validation({ file: ['圖片損壞或不完整，無法解碼'] }, '圖片損壞或不完整，無法解碼')
      }
    })
  }

  // 由原檔產生全部衍生圖到 staging；失敗時清掉已產生的暫存檔並拋出 MediaProcessingError
  async generateVariants(originalPath: string): Promise<GeneratedVariant[]> {
    return this.limiter.run(async () => {
      const generated: GeneratedVariant[] = []
      // 正在寫入的暫存檔；失敗時可能已寫出部分內容，需一併清除
      let pending: string | undefined
      try {
        for (const variant of MEDIA_VARIANTS) {
          const edge = MEDIA_VARIANT_LONG_EDGE[variant]
          const stagingPath = this.storage.createStagingPath(`variant-${variant}`, '.webp')
          pending = stagingPath
          const info = await this.pipeline(originalPath)
            .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
            .webp({ quality: WEBP_QUALITY })
            .toFile(stagingPath)
          generated.push({ variant, stagingPath, width: info.width, height: info.height, bytes: info.size })
          pending = undefined
        }
        return generated
      } catch (error) {
        const leftovers = [...generated.map((item) => item.stagingPath), ...(pending === undefined ? [] : [pending])]
        await Promise.allSettled(leftovers.map((path) => this.storage.removeStaging(path)))
        throw new MediaProcessingError(describeProcessingError(error), { cause: error })
      }
    })
  }

  // 由原檔產生首頁主視覺高解析版到 staging（裁切框以轉正後的座標計算；與一般衍生圖相同的解碼設定，品質較高）。
  // 失敗時清掉已產生的暫存檔並拋出 MediaProcessingError
  async generateHeroVariants(originalPath: string, specs: readonly HeroVariantSpec[]): Promise<GeneratedHeroVariant[]> {
    return this.limiter.run(async () => {
      const generated: GeneratedHeroVariant[] = []
      let pending: string | undefined
      try {
        for (const spec of specs) {
          const stagingPath = this.storage.createStagingPath(`variant-${spec.variant}`, '.webp')
          pending = stagingPath
          // autoOrient 開啟時 Sharp 先轉正再裁切；輸出尺寸照計算結果（與預覽站腳本相同），與來源同尺寸時不重新取樣
          let image = this.pipeline(originalPath)
          if (spec.crop !== null) image = image.extract(spec.crop)
          image = image.resize({ width: spec.width, height: spec.height, fit: 'fill', withoutEnlargement: true })
          const info = await image.webp({ quality: HERO_WEBP_QUALITY }).toFile(stagingPath)
          generated.push({ variant: spec.variant, stagingPath, width: info.width, height: info.height, bytes: info.size })
          pending = undefined
        }
        return generated
      } catch (error) {
        const leftovers = [...generated.map((item) => item.stagingPath), ...(pending === undefined ? [] : [pending])]
        await Promise.allSettled(leftovers.map((path) => this.storage.removeStaging(path)))
        throw new MediaProcessingError(describeProcessingError(error), { cause: error })
      }
    })
  }

  private pipeline(path: string): sharp.Sharp {
    return sharp(path, {
      failOn: 'error',
      limitInputPixels: this.config.media.maxPixels,
      autoOrient: true,
      sequentialRead: true,
    })
  }
}

// 給使用者看的失敗原因；不帶出伺服器路徑
function describeProcessingError(error: unknown): string {
  const code = nodeErrorCode(error)
  if (code === 'ENOENT') return '找不到原檔，無法產生衍生圖'
  if (code === 'ENOSPC') return '儲存空間不足，無法產生衍生圖'
  if (code === 'EACCES' || code === 'EPERM') return '沒有寫入媒體目錄的權限'
  return '產生衍生圖時發生錯誤，請重試；若持續失敗請改用其他檔案'
}
