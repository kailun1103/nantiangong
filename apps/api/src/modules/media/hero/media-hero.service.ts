import { randomBytes } from 'node:crypto'
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import { lockRowForUpdate } from '../../../database/locking'
import { PrismaService } from '../../../database/prisma.service'
import { runInTransaction } from '../../../database/transactions'
import { MediaStatus } from '../../../generated/prisma/enums'
import { readPublishedHomeHero } from '../../content/content-home-hero'
import { heroFocalKey, parseHeroVariant } from '../../content/public-image'
import { tryMaintenanceXactLock } from '../../ops/maintenance-lock'
import { HERO_VARIANT_PREFIX, isMediaVariantName } from '../media.constants'
import { MediaProcessorService } from '../processing/media-processor.service'
import { MediaStorage, variantKey } from '../storage/media-storage'
import { type HeroVariantSpec, planHeroVariants } from './hero-variant-plan'

export interface HeroVariantsResult {
  mediaId: string
  focalKey: string
  // 本次新產生的規格名稱
  created: string[]
  // 本次清除的舊橫幅（任何媒體）
  removed: string[]
  // 沒有產生的原因：媒體不存在、尚未處理完成（或已回收）、服務正在關閉
  skipped?: 'missing' | 'not-ready' | 'closing'
}

// 首頁主視覺高解析版（hero-*）：由原檔產生寬螢幕橫幅與高解析整張圖，存成一般衍生圖資料列（media_variants）。
// - 所有工作依序執行（單張大圖就很吃記憶體；也讓產生與清除不會交錯）；同一媒體＋焦點進行中或排隊中的請求共用同一個工作
// - 已存在的規格不重做；寫入前在 media_assets 鎖內再確認一次，多個程序同時產生也不會重複
// - 每次做完清除不是「目前公開首頁主視覺＋焦點」的橫幅（hero-full-* 保留，換回同一張圖可直接沿用）
// - 發布首頁後與 API 啟動後在背景執行，失敗只記錄，不影響發布
@Injectable()
export class MediaHeroService implements OnModuleDestroy {
  private readonly logger = new Logger(MediaHeroService.name)
  // 同一媒體＋焦點的工作（排隊中或進行中）
  private readonly jobs = new Map<string, Promise<HeroVariantsResult>>()
  // 工作佇列的尾端；新工作接在後面
  private tail: Promise<unknown> = Promise.resolve()
  // 已排隊、還沒開始的首頁同步；開始時才讀目前公開的首頁，因此不必重複排隊
  private pendingSync = false
  private closing = false

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorage,
    private readonly processor: MediaProcessorService,
  ) {}

  // 關閉時不再開始新工作，並等進行中的工作結束（在資料庫斷線之前）
  async onModuleDestroy(): Promise<void> {
    this.closing = true
    await this.whenIdle()
  }

  // 等目前排隊與進行中的工作全部結束（測試與關閉用）
  async whenIdle(): Promise<void> {
    let current: Promise<unknown>
    do {
      current = this.tail
      await current
    } while (current !== this.tail)
  }

  // 背景同步目前公開首頁的主視覺；不等待、不拋錯
  scheduleHomeHeroSync(reason: string): void {
    if (this.closing || this.pendingSync) return
    this.pendingSync = true
    this.enqueue(async () => {
      this.pendingSync = false
      return this.syncHomeHero()
    }).catch((error: unknown) => {
      this.logger.error(`首頁主視覺高解析版產生失敗（${reason}）`, describeError(error))
    })
  }

  // 產生指定媒體＋焦點的高解析版（缺的才做），並清除過時的橫幅
  ensureHeroVariants(mediaId: string, focalY: number): Promise<HeroVariantsResult> {
    const id = mediaId.toLowerCase()
    const focalKey = heroFocalKey(focalY)
    const jobKey = `${id}:${focalKey}`
    const existing = this.jobs.get(jobKey)
    if (existing !== undefined) return existing
    const job = this.enqueue(() => this.generate(id, focalKey))
    this.jobs.set(jobKey, job)
    const release = (): void => {
      if (this.jobs.get(jobKey) === job) this.jobs.delete(jobKey)
    }
    job.then(release, release)
    return job
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(() => task())
    this.tail = run.catch(() => undefined)
    return run
  }

  // 讀目前公開首頁的主視覺並產生；沒有主視覺時只清除舊橫幅
  private async syncHomeHero(): Promise<HeroVariantsResult | null> {
    if (this.closing) return null
    const hero = await readPublishedHomeHero(this.prisma)
    if (hero === null) {
      const removed = await this.pruneStaleBands()
      if (removed.length > 0) this.logger.log(`首頁沒有主視覺，已清除 ${removed.length} 個舊的高解析橫幅`)
      return null
    }
    return this.generate(hero.mediaId, heroFocalKey(hero.focalY))
  }

  private async generate(mediaId: string, focalKey: string): Promise<HeroVariantsResult> {
    const result: HeroVariantsResult = { mediaId, focalKey, created: [], removed: [] }
    if (this.closing) return { ...result, skipped: 'closing' }
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: {
        status: true,
        trashedAt: true,
        storageKey: true,
        width: true,
        height: true,
        variants: { select: { variant: true, width: true } },
      },
    })
    if (asset === null) return { ...result, skipped: 'missing' }
    const normalWidths = asset.variants.filter((item) => isMediaVariantName(item.variant)).map((item) => item.width)
    if (asset.status !== MediaStatus.READY || asset.trashedAt !== null || asset.width === null || asset.height === null || normalWidths.length === 0) {
      return { ...result, skipped: 'not-ready' }
    }

    const plan = planHeroVariants({
      width: asset.width,
      height: asset.height,
      focalY: Number(focalKey) / 1000,
      largestVariantWidth: Math.max(...normalWidths),
    })
    const existing = new Set(asset.variants.map((item) => item.variant))
    const missing = plan.variants.filter((spec) => !existing.has(spec.variant))
    if (missing.length > 0) {
      result.created = await this.createVariants(mediaId, asset.storageKey, missing)
      if (result.created.length > 0) this.logger.log(`已產生首頁主視覺高解析版：${mediaId}（${result.created.join('、')}）`)
    }
    result.removed = await this.pruneStaleBands()
    return result
  }

  // 產生到 staging → 移入正式位置 → 在媒體鎖內寫入資料列（已存在或媒體已不可用時放棄並刪檔）
  private async createVariants(mediaId: string, originalKey: string, specs: readonly HeroVariantSpec[]): Promise<string[]> {
    const generated = await this.processor.generateHeroVariants(this.storage.localPath(originalKey), specs)
    const token = randomBytes(6).toString('hex')
    const committed: Array<{ variant: string; storageKey: string; width: number; height: number; bytes: number }> = []
    try {
      for (const item of generated) {
        const storageKey = variantKey(mediaId, item.variant, token)
        await this.storage.commitStagedFile(item.stagingPath, storageKey)
        committed.push({ variant: item.variant, storageKey, width: item.width, height: item.height, bytes: item.bytes })
      }
      const applied = await runInTransaction(this.prisma, async (tx) => {
        if (!(await lockRowForUpdate(tx, 'media_assets', mediaId))) return []
        const current = await tx.mediaAsset.findUniqueOrThrow({
          where: { id: mediaId },
          select: { status: true, trashedAt: true, variants: { where: { variant: { startsWith: HERO_VARIANT_PREFIX } }, select: { variant: true } } },
        })
        if (current.status !== MediaStatus.READY || current.trashedAt !== null) return []
        const present = new Set(current.variants.map((item) => item.variant))
        const rows = committed.filter((item) => !present.has(item.variant))
        if (rows.length > 0) {
          await tx.mediaVariant.createMany({ data: rows.map((item) => ({ mediaId, ...item, mime: 'image/webp' })) })
        }
        return rows.map((item) => item.variant)
      })
      const unused = committed.filter((item) => !applied.includes(item.variant)).map((item) => item.storageKey)
      await this.removeKeysQuietly(unused)
      return applied
    } catch (error) {
      await Promise.allSettled(generated.map((item) => this.storage.removeStaging(item.stagingPath)))
      await this.removeKeysQuietly(committed.map((item) => item.storageKey))
      throw error
    }
  }

  // 清除不是「目前公開首頁主視覺＋焦點」的橫幅（資料列與檔案）；備份／還原進行中時這次先不清
  private async pruneStaleBands(): Promise<string[]> {
    const stale = await runInTransaction(this.prisma, async (tx) => {
      if (!(await tryMaintenanceXactLock(tx))) return null
      const hero = await readPublishedHomeHero(tx)
      const keepKey = hero === null ? null : heroFocalKey(hero.focalY)
      const rows = await tx.mediaVariant.findMany({
        where: { variant: { startsWith: HERO_VARIANT_PREFIX } },
        select: { id: true, mediaId: true, variant: true, storageKey: true },
      })
      const targets = rows.filter((row) => {
        const parsed = parseHeroVariant(row.variant)
        if (parsed === null || parsed.focalKey === 'full') return false
        return !(hero !== null && row.mediaId === hero.mediaId && parsed.focalKey === keepKey)
      })
      if (targets.length > 0) await tx.mediaVariant.deleteMany({ where: { id: { in: targets.map((row) => row.id) } } })
      return targets
    })
    if (stale === null) {
      this.logger.warn('備份或還原進行中，舊的首頁高解析橫幅留待下次清除')
      return []
    }
    await this.removeKeysQuietly(stale.map((row) => row.storageKey))
    return stale.map((row) => `${row.mediaId}/${row.variant}`)
  }

  private async removeKeysQuietly(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      await this.storage.remove(key).catch((error: unknown) => {
        this.logger.warn(`清除首頁高解析版檔案失敗：${key}：${error instanceof Error ? error.message : String(error)}`)
      })
    }
  }
}

// 記錄用：含 cause（MediaProcessingError 的訊息是給使用者看的，實際原因在 cause）
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const cause: unknown = error.cause
  return cause === undefined ? (error.stack ?? error.message) : `${error.stack ?? error.message}\n原因：${describeError(cause)}`
}
