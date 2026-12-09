import { copyFile, readFile, realpath, stat } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Injectable } from '@nestjs/common'
import { AppError, type FieldErrors } from '../../common/errors/app-error'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../database/prisma.service'
import { MaintenanceKind, MaintenanceStatus, MediaStatus } from '../../generated/prisma/enums'
import { parseManifest, type ManifestIssue, type ManifestRow } from './import/manifest'
import { IMPORT_CATEGORY } from './media.constants'
import { MediaIngestService } from './media-ingest.service'
import { MediaStorage } from './storage/media-storage'

// 匯入來源只能位於此目錄內（相對專案根目錄）
export const IMPORT_SOURCE_DIR = join('assets', 'source')

export interface ImportItemResult {
  line: number
  filename: string
  outcome: 'imported' | 'duplicate' | 'failed'
  mediaId?: string
  reason?: string
}

export interface ImportSummary {
  runId: string
  manifestPath: string
  total: number
  imported: number
  duplicates: number
  failed: number
  // 已匯入但衍生圖處理失敗（可在後台重試）
  processingFailed: number
  items: ImportItemResult[]
  durationMs: number
  peakRssBytes: number
}

export interface ImportOptions {
  // manifest 路徑：相對路徑以專案根目錄解析
  manifest: string
  // 來源目錄（絕對路徑）；省略為專案根目錄下的 assets/source。測試使用暫存目錄時指定
  sourceRoot?: string
  // 每處理完一筆的回呼（CLI 用來即時列印）
  onItem?: (item: ImportItemResult, index: number, total: number) => void
}

// media:import：依 manifest 逐列驗證（路徑在 assets/source 內、存在、大小與 SHA-256 相符）後匯入。
// 只讀取來源檔，先複製到 staging 再處理，絕不修改或移動來源；SHA-256 相同視為重複。
@Injectable()
export class MediaImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly storage: MediaStorage,
    private readonly ingest: MediaIngestService,
  ) {}

  async run(options: ImportOptions): Promise<ImportSummary> {
    const startedAt = Date.now()
    const repoRoot = this.config.storage.repoRoot
    const manifestPath = isAbsolute(options.manifest) ? resolve(options.manifest) : resolve(repoRoot, options.manifest)
    const manifestLabel = toPosix(relative(repoRoot, manifestPath)) || manifestPath
    const parsed = parseManifest(await readFile(manifestPath, 'utf8'))

    const run = await this.prisma.maintenanceRun.create({
      data: {
        kind: MaintenanceKind.MEDIA_IMPORT,
        status: MaintenanceStatus.RUNNING,
        manifestPath: manifestLabel,
        initiatedBy: `media:import（${safeUsername()}）`,
      },
      select: { id: true },
    })

    let peakRss = process.memoryUsage().rss
    const sampler = setInterval(() => {
      peakRss = Math.max(peakRss, process.memoryUsage().rss)
    }, 200)
    sampler.unref()

    const total = parsed.rows.length + parsed.issues.length
    const items: ImportItemResult[] = parsed.issues.map((issue) => failedItem(issue))
    items.forEach((item, index) => options.onItem?.(item, index, total))
    try {
      const sourceDir = resolve(options.sourceRoot ?? resolve(repoRoot, IMPORT_SOURCE_DIR))
      const sourceRoot = await realpath(sourceDir).catch(() => {
        throw new Error(`找不到匯入來源目錄：${toPosix(relative(repoRoot, sourceDir))}`)
      })
      // 以處理併發數平行處理；實際解碼仍受 MEDIA_PROCESS_CONCURRENCY 限制
      let cursor = 0
      const workers = Array.from({ length: Math.max(1, this.config.media.processConcurrency) }, async () => {
        for (;;) {
          const row = parsed.rows[cursor]
          cursor += 1
          if (row === undefined) return
          const item = await this.importRow(row, repoRoot, sourceDir, sourceRoot)
          items.push(item)
          options.onItem?.(item, items.length - 1, total)
        }
      })
      await Promise.all(workers)
    } catch (error) {
      clearInterval(sampler)
      await this.prisma.maintenanceRun.update({
        where: { id: run.id },
        data: {
          status: MaintenanceStatus.FAILED,
          finishedAt: new Date(),
          result: { error: error instanceof Error ? error.message : String(error) },
        },
      })
      throw error
    }
    clearInterval(sampler)
    peakRss = Math.max(peakRss, process.memoryUsage().rss)

    items.sort((a, b) => a.line - b.line)
    const count = (outcome: ImportItemResult['outcome']): number => items.filter((item) => item.outcome === outcome).length
    const summary: ImportSummary = {
      runId: run.id,
      manifestPath: manifestLabel,
      total,
      imported: count('imported'),
      duplicates: count('duplicate'),
      failed: count('failed'),
      processingFailed: items.filter((item) => item.outcome === 'imported' && item.reason !== undefined).length,
      items,
      durationMs: Date.now() - startedAt,
      peakRssBytes: peakRss,
    }
    await this.prisma.maintenanceRun.update({
      where: { id: run.id },
      data: {
        status: summary.failed === 0 && summary.processingFailed === 0 ? MaintenanceStatus.SUCCEEDED : MaintenanceStatus.FAILED,
        finishedAt: new Date(),
        result: {
          total: summary.total,
          imported: summary.imported,
          duplicates: summary.duplicates,
          failed: summary.failed,
          processingFailed: summary.processingFailed,
          durationMs: summary.durationMs,
          peakRssBytes: summary.peakRssBytes,
          failures: items
            .filter((item) => item.outcome === 'failed' || item.reason !== undefined)
            .map((item) => ({ line: item.line, filename: item.filename, reason: item.reason ?? '' })),
        },
      },
    })
    return summary
  }

  private async importRow(
    row: ManifestRow,
    repoRoot: string,
    sourceDir: string,
    sourceRoot: string,
  ): Promise<ImportItemResult> {
    const base = { line: row.line, filename: row.filename }
    try {
      const sourcePath = await this.verifySource(row, repoRoot, sourceDir, sourceRoot)
      const existing = await this.ingest.findBySha256(row.sha256)
      if (existing !== null) return { ...base, outcome: 'duplicate', mediaId: existing.id }

      // 複製到 staging 處理；來源檔只讀取，不移動、不改寫
      const stagingPath = this.storage.createStagingPath('import')
      try {
        await copyFile(sourcePath, stagingPath)
      } catch (error) {
        await this.storage.removeStaging(stagingPath)
        throw error
      }
      const result = await this.ingest.ingest({
        stagingPath,
        originalFilename: row.filename,
        actorId: null,
        category: IMPORT_CATEGORY,
        expectedSha256: row.sha256,
        auditAction: 'media.imported',
        auditExtra: { sourcePath: { from: null, to: toPosix(relative(repoRoot, sourcePath)) } },
      })
      if (result.duplicate) return { ...base, outcome: 'duplicate', mediaId: result.mediaId }
      if (result.status === MediaStatus.FAILED) {
        return { ...base, outcome: 'imported', mediaId: result.mediaId, reason: `衍生圖處理失敗：${result.processingError ?? ''}` }
      }
      return { ...base, outcome: 'imported', mediaId: result.mediaId }
    } catch (error) {
      return { ...base, outcome: 'failed', reason: describeError(error) }
    }
  }

  // 路徑必須在來源目錄內（以實際路徑比對，連結也不能跳出）、存在、大小與 SHA-256 相符
  private async verifySource(row: ManifestRow, repoRoot: string, sourceDir: string, sourceRoot: string): Promise<string> {
    if (isAbsolute(row.relativePath)) throw new Error('relative_path 必須是相對專案根目錄的路徑')
    const label = toPosix(relative(repoRoot, sourceDir))
    const candidate = resolve(repoRoot, row.relativePath)
    if (!isInside(candidate, sourceDir)) throw new Error(`路徑不在 ${label} 內`)
    let real: string
    try {
      real = await realpath(candidate)
    } catch {
      throw new Error('找不到檔案')
    }
    if (!isInside(real, sourceRoot)) throw new Error(`實際路徑不在 ${label} 內`)
    const info = await stat(real)
    if (!info.isFile()) throw new Error('不是一般檔案')
    if (info.size !== row.bytes) throw new Error(`檔案大小不符（清單 ${row.bytes}、實際 ${info.size}）`)
    const sha256 = await this.ingest.sha256File(real)
    if (sha256 !== row.sha256) throw new Error('SHA-256 與清單不符')
    return real
  }
}

function isInside(path: string, root: string): boolean {
  return path.startsWith(root.endsWith(sep) ? root : root + sep)
}

function toPosix(path: string): string {
  return path.split(sep).join('/')
}

function failedItem(issue: ManifestIssue): ImportItemResult {
  return { line: issue.line, filename: issue.filename, outcome: 'failed', reason: issue.reason }
}

// 失敗原因：AppError 的欄位訊息與主訊息不同時才附在括號內（相同或重複的不再列一次）
function describeError(error: unknown): string {
  if (error instanceof AppError) {
    const detail = [...new Set(flattenMessages(error.fieldErrors))].filter((message) => message !== error.message)
    return detail.length > 0 ? `${error.message}（${detail.join('；')}）` : error.message
  }
  return error instanceof Error ? error.message : String(error)
}

function flattenMessages(fieldErrors: FieldErrors): string[] {
  return Object.values(fieldErrors).flatMap((value) => (Array.isArray(value) ? value : flattenMessages(value)))
}

function safeUsername(): string {
  try {
    return userInfo().username
  } catch {
    // 部分環境沒有使用者資訊
    return 'unknown'
  }
}
