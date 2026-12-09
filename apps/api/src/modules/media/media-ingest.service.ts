import { randomBytes, randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common'
import { AppError } from '../../common/errors/app-error'
import { AppConfig } from '../../config/app-config'
import { isUniqueViolation } from '../../database/database-errors'
import { lockRowForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransaction } from '../../database/transactions'
import { MediaStatus } from '../../generated/prisma/enums'
import { AuditService } from '../audit/audit.service'
import { formatByteLimit, MEDIA_AUDIT_RESOURCE, MEDIA_TITLE_MAX, STAGING_MAX_AGE_MS } from './media.constants'
import { canRetryProcessing } from './media.mapper'
import { MediaProcessingError, MediaProcessorService, type GeneratedVariant } from './processing/media-processor.service'
import { MediaStorage, originalKey, variantKey } from './storage/media-storage'

export interface IngestInput {
  // 已在 staging 內的檔案；處理後一定會被移走或刪除
  stagingPath: string
  originalFilename: string
  // 後台上傳者；匯入指令為 null
  actorId: string | null
  requestId?: string | null
  category?: string | null
  // 匯入時與 manifest 比對；不符就拒絕
  expectedSha256?: string
  auditAction: 'media.uploaded' | 'media.imported'
  // 稽核額外資訊（例如匯入來源路徑）
  auditExtra?: Record<string, unknown>
}

export interface IngestResult {
  mediaId: string
  duplicate: boolean
  status: MediaStatus
  processingError: string | null
}

export interface ProcessResult {
  status: MediaStatus
  processingError: string | null
}

// 上傳與匯入共用的流程：
//   staging 收檔 → SHA-256 去重 → 檔頭與完整解碼驗證 → 原檔移入 originals（新 key，不覆寫）→ 建立 PROCESSING 資料
//   → 產生衍生圖（限併發）→ 衍生圖移入 variants → 同一交易寫入衍生圖並標 READY；失敗標 FAILED，可重試
@Injectable()
export class MediaIngestService implements OnModuleInit {
  private readonly logger = new Logger(MediaIngestService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    private readonly storage: MediaStorage,
    private readonly processor: MediaProcessorService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.storage.ensureReady()
    const removed = await this.storage.cleanupStaging(STAGING_MAX_AGE_MS)
    if (removed > 0) this.logger.log(`已清除 ${removed} 個過期的媒體暫存檔`)
  }

  sha256File(path: string): Promise<string> {
    return this.processor.sha256File(path)
  }

  async findBySha256(sha256: string): Promise<{ id: string; status: MediaStatus } | null> {
    return this.prisma.mediaAsset.findUnique({ where: { sha256 }, select: { id: true, status: true } })
  }

  async ingest(input: IngestInput): Promise<IngestResult> {
    let staged = true
    try {
      const info = await stat(input.stagingPath)
      if (info.size === 0) throw AppError.validation({ file: ['檔案是空的'] }, '檔案是空的')
      if (info.size > this.config.media.maxUploadBytes) {
        throw new AppError('PAYLOAD_TOO_LARGE', `檔案超過上限 ${formatByteLimit(this.config.media.maxUploadBytes)}`)
      }

      const sha256 = await this.processor.sha256File(input.stagingPath)
      if (input.expectedSha256 !== undefined && input.expectedSha256 !== sha256) {
        throw AppError.validation({ file: ['檔案內容與清單的 SHA-256 不符'] }, '檔案內容與清單的 SHA-256 不符')
      }
      const existing = await this.findBySha256(sha256)
      if (existing !== null) return duplicateResult(existing)

      const probed = await this.processor.probe(input.stagingPath)
      await this.processor.verifyDecodable(input.stagingPath)

      // 先把原檔放到全新的 key，再建立資料列；建立失敗時刪除這個只屬於本次的檔案
      const mediaId = randomUUID()
      const storageKey = originalKey(mediaId, probed.extension)
      await this.storage.commitStagedFile(input.stagingPath, storageKey)
      staged = false

      const originalFilename = sanitizeFilename(input.originalFilename)
      try {
        await runInTransaction(this.prisma, async (tx) => {
          await tx.mediaAsset.create({
            data: {
              id: mediaId,
              originalFilename,
              storageKey,
              mime: probed.mime,
              bytes: info.size,
              width: probed.width,
              height: probed.height,
              sha256,
              title: originalFilename.slice(0, MEDIA_TITLE_MAX),
              category: input.category ?? null,
              status: MediaStatus.PROCESSING,
              createdById: input.actorId,
            },
          })
          await this.audit.record(
            {
              actorId: input.actorId,
              resourceType: MEDIA_AUDIT_RESOURCE,
              resourceId: mediaId,
              action: input.auditAction,
              changes: {
                originalFilename: { from: null, to: originalFilename },
                sha256: { from: null, to: sha256 },
                bytes: { from: null, to: info.size },
                mime: { from: null, to: probed.mime },
                ...input.auditExtra,
              },
              requestId: input.requestId ?? null,
            },
            tx,
          )
        })
      } catch (error) {
        await this.removeKeysQuietly([storageKey])
        // 同時上傳相同檔案：另一個請求先建立了資產
        if (isUniqueViolation(error)) {
          const winner = await this.findBySha256(sha256)
          if (winner !== null) return duplicateResult(winner)
        }
        throw error
      }

      const result = await this.processVariants(mediaId)
      return { mediaId, duplicate: false, ...result }
    } finally {
      if (staged) await this.storage.removeStaging(input.stagingPath).catch((error: unknown) => this.logCleanupError(error))
    }
  }

  // 重新處理：只允許處理失敗或處理中斷的資產；先在鎖內改回 PROCESSING，避免兩個請求同時處理
  async retry(mediaId: string, actorId: string, requestId: string): Promise<ProcessResult> {
    await runInTransaction(this.prisma, async (tx) => {
      if (!(await lockRowForUpdate(tx, 'media_assets', mediaId))) throw new AppError('NOT_FOUND', '找不到此媒體')
      const current = await tx.mediaAsset.findUniqueOrThrow({ where: { id: mediaId } })
      if (!canRetryProcessing(current)) {
        throw new AppError(
          'INVALID_TRANSITION',
          current.status === MediaStatus.READY ? '此媒體已處理完成，不需要重試' : '此媒體正在處理中，請稍後再看結果',
        )
      }
      await tx.mediaAsset.update({ where: { id: mediaId }, data: { status: MediaStatus.PROCESSING, processingError: null } })
      await this.audit.record(
        {
          actorId,
          resourceType: MEDIA_AUDIT_RESOURCE,
          resourceId: mediaId,
          action: 'media.retried',
          changes: { status: { from: current.status, to: MediaStatus.PROCESSING } },
          requestId,
        },
        tx,
      )
    })
    return this.processVariants(mediaId)
  }

  // 產生衍生圖並在成功後標 READY。呼叫前資產須為 PROCESSING
  async processVariants(mediaId: string): Promise<ProcessResult> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: mediaId }, select: { storageKey: true } })
    if (asset === null) throw new AppError('NOT_FOUND', '找不到此媒體')

    let generated: GeneratedVariant[]
    try {
      generated = await this.processor.generateVariants(this.storage.localPath(asset.storageKey))
    } catch (error) {
      return this.markFailed(mediaId, error)
    }

    const committed: string[] = []
    try {
      const token = randomBytes(6).toString('hex')
      const variants: Array<GeneratedVariant & { storageKey: string }> = []
      for (const item of generated) {
        const key = variantKey(mediaId, item.variant, token)
        await this.storage.commitStagedFile(item.stagingPath, key)
        committed.push(key)
        variants.push({ ...item, storageKey: key })
      }

      const outcome = await runInTransaction(this.prisma, async (tx) => {
        if (!(await lockRowForUpdate(tx, 'media_assets', mediaId))) return { applied: false, staleKeys: [] }
        const current = await tx.mediaAsset.findUniqueOrThrow({ where: { id: mediaId }, select: { status: true } })
        // 已被其他處理完成，或狀態已改變：放棄本次結果
        if (current.status !== MediaStatus.PROCESSING) return { applied: false, staleKeys: [] }
        const previous = await tx.mediaVariant.findMany({ where: { mediaId }, select: { storageKey: true } })
        await tx.mediaVariant.deleteMany({ where: { mediaId } })
        await tx.mediaVariant.createMany({
          data: variants.map((item) => ({
            mediaId,
            variant: item.variant,
            storageKey: item.storageKey,
            width: item.width,
            height: item.height,
            mime: 'image/webp',
            bytes: item.bytes,
          })),
        })
        await tx.mediaAsset.update({
          where: { id: mediaId },
          data: { status: MediaStatus.READY, processingError: null },
        })
        return { applied: true, staleKeys: previous.map((item) => item.storageKey) }
      })

      if (!outcome.applied) {
        await this.removeKeysQuietly(committed)
        const latest = await this.prisma.mediaAsset.findUnique({
          where: { id: mediaId },
          select: { status: true, processingError: true },
        })
        if (latest === null) throw new AppError('NOT_FOUND', '找不到此媒體')
        return { status: latest.status, processingError: latest.processingError }
      }
      await this.removeKeysQuietly(outcome.staleKeys)
      return { status: MediaStatus.READY, processingError: null }
    } catch (error) {
      await Promise.allSettled(generated.map((item) => this.storage.removeStaging(item.stagingPath)))
      await this.removeKeysQuietly(committed)
      if (error instanceof AppError) throw error
      return this.markFailed(mediaId, error)
    }
  }

  private async markFailed(mediaId: string, error: unknown): Promise<ProcessResult> {
    const message = error instanceof MediaProcessingError ? error.userMessage : '儲存衍生圖時發生錯誤，請重試'
    this.logger.error(`媒體處理失敗：${mediaId}`, error instanceof Error ? error.stack : String(error))
    await this.prisma.mediaAsset.updateMany({
      where: { id: mediaId, status: MediaStatus.PROCESSING },
      data: { status: MediaStatus.FAILED, processingError: message },
    })
    return { status: MediaStatus.FAILED, processingError: message }
  }

  private async removeKeysQuietly(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      await this.storage.remove(key).catch((error: unknown) => this.logCleanupError(error))
    }
  }

  private logCleanupError(error: unknown): void {
    this.logger.warn(`清除媒體暫存或檔案失敗：${error instanceof Error ? error.message : String(error)}`)
  }
}

function duplicateResult(existing: { id: string; status: MediaStatus }): IngestResult {
  return { mediaId: existing.id, duplicate: true, status: existing.status, processingError: null }
}

// 原檔名只保留檔名本身，去除路徑與控制字元
export function sanitizeFilename(name: string): string {
  const base = basename(name.replaceAll('\\', '/'))
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  return (cleaned === '' ? 'image' : cleaned).slice(0, 255)
}
