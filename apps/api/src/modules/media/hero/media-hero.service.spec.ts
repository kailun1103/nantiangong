import { Logger } from '@nestjs/common'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrismaService } from '../../../database/prisma.service'
import type { GeneratedHeroVariant, MediaProcessorService } from '../processing/media-processor.service'
import type { MediaStorage } from '../storage/media-storage'
import type { HeroVariantSpec } from './hero-variant-plan'
import { MediaHeroService } from './media-hero.service'

const MEDIA_ID = '0a1b2c3d-0000-4000-8000-000000000001'
const OTHER_ID = '0a1b2c3d-0000-4000-8000-000000000002'

interface Row {
  id: string
  mediaId: string
  variant: string
  storageKey: string
  width: number
  height: number
}

// 以記憶體模擬會用到的 Prisma 查詢（媒體、衍生圖、首頁公開版本、鎖）
class FakeDatabase {
  status: 'READY' | 'PROCESSING' = 'READY'
  rows: Row[] = [
    { id: 'r1', mediaId: MEDIA_ID, variant: 'w400', storageKey: 'variants/0a/w400.webp', width: 267, height: 400 },
    { id: 'r2', mediaId: MEDIA_ID, variant: 'w2400', storageKey: 'variants/0a/w2400.webp', width: 1599, height: 2400 },
  ]
  home: { mediaId: string; focalY: number } | null = { mediaId: MEDIA_ID, focalY: 0.38 }
  private seq = 0

  insert(row: Omit<Row, 'id'>): void {
    this.seq += 1
    this.rows.push({ id: `n${this.seq}`, ...row })
  }

  names(mediaId = MEDIA_ID): string[] {
    return this.rows.filter((row) => row.mediaId === mediaId).map((row) => row.variant)
  }

  client(): PrismaService {
    const heroRows = (mediaId: string) => this.rows.filter((row) => row.mediaId === mediaId && row.variant.startsWith('hero-'))
    const client = {
      mediaAsset: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === MEDIA_ID
            ? {
                status: this.status,
                trashedAt: null,
                storageKey: 'originals/0a/original.jpg',
                width: 5046,
                height: 7572,
                variants: this.rows.filter((row) => row.mediaId === MEDIA_ID).map((row) => ({ variant: row.variant, width: row.width })),
              }
            : null,
        findUniqueOrThrow: async ({ where }: { where: { id: string } }) => ({
          status: this.status,
          trashedAt: null,
          variants: heroRows(where.id).map((row) => ({ variant: row.variant })),
        }),
      },
      mediaVariant: {
        createMany: async ({ data }: { data: Array<Omit<Row, 'id'>> }) => {
          for (const row of data) this.insert(row)
          return { count: data.length }
        },
        findMany: async () => this.rows.filter((row) => row.variant.startsWith('hero-')),
        deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
          this.rows = this.rows.filter((row) => !where.id.in.includes(row.id))
          return { count: where.id.in.length }
        },
      },
      contentEntry: {
        findFirst: async () =>
          this.home === null
            ? null
            : { publishedRevision: { payload: { kind: 'HOME', heroImage: { mediaId: this.home.mediaId, alt: '', focalX: 0.5, focalY: this.home.focalY } } } },
      },
      // 標籤樣板呼叫（維護鎖）第一個參數是陣列；Prisma.sql 呼叫（鎖定媒體列）是物件
      $queryRaw: async (first: unknown) => (Array.isArray(first) ? [{ locked: true }] : [{ id: MEDIA_ID }]),
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(client),
    }
    return client as unknown as PrismaService
  }
}

class FakeStorage {
  committed: string[] = []
  removed: string[] = []

  localPath(key: string): string {
    return key
  }

  async commitStagedFile(_staging: string, key: string): Promise<void> {
    this.committed.push(key)
  }

  async remove(key: string): Promise<void> {
    this.removed.push(key)
  }

  async removeStaging(): Promise<void> {}
}

class FakeProcessor {
  calls: string[][] = []
  // 設定後，產生時先等它（模擬耗時處理）
  gate: Promise<void> | undefined
  // 產生途中執行（模擬另一個程序同時寫入）
  during: (() => void) | undefined

  async generateHeroVariants(_path: string, specs: readonly HeroVariantSpec[]): Promise<GeneratedHeroVariant[]> {
    this.calls.push(specs.map((spec) => spec.variant))
    if (this.gate !== undefined) await this.gate
    this.during?.()
    return specs.map((spec) => ({ variant: spec.variant, stagingPath: `staging/${spec.variant}`, width: spec.width, height: spec.height, bytes: 10 }))
  }
}

function setup() {
  const db = new FakeDatabase()
  const storage = new FakeStorage()
  const processor = new FakeProcessor()
  const service = new MediaHeroService(db.client(), storage as unknown as MediaStorage, processor as unknown as MediaProcessorService)
  return { db, storage, processor, service }
}

const BANDS_0380 = ['hero-0380-1920', 'hero-0380-2880', 'hero-0380-3840', 'hero-0380-5046']

describe('MediaHeroService', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
  })

  it('同一媒體＋焦點同時要求只產生一次；之後再要求時已存在的規格不重做', async () => {
    const { db, processor, service } = setup()
    let open!: () => void
    processor.gate = new Promise((resolve) => (open = resolve))
    const first = service.ensureHeroVariants(MEDIA_ID, 0.38)
    // 0.3804 與 0.38 四捨五入後是同一個焦點
    const second = service.ensureHeroVariants(MEDIA_ID.toUpperCase(), 0.3804)
    expect(second).toBe(first)
    open()
    const result = await first
    expect(result.created).toEqual([...BANDS_0380, 'hero-full-2400'])
    expect(processor.calls).toHaveLength(1)
    expect(db.names().filter((name) => name.startsWith('hero-'))).toEqual([...BANDS_0380, 'hero-full-2400'])

    processor.gate = undefined
    const again = await service.ensureHeroVariants(MEDIA_ID, 0.38)
    expect(again.created).toEqual([])
    expect(processor.calls).toHaveLength(1)
  })

  it('換焦點：產生新焦點的橫幅，清除舊焦點的橫幅（資料列與檔案），整張圖保留', async () => {
    const { db, storage, service } = setup()
    await service.ensureHeroVariants(MEDIA_ID, 0.38)
    const oldKeys = db.rows.filter((row) => row.variant.startsWith('hero-0380-')).map((row) => row.storageKey)

    db.home = { mediaId: MEDIA_ID, focalY: 0.6 }
    const result = await service.ensureHeroVariants(MEDIA_ID, 0.6)
    expect(result.created).toEqual(['hero-0600-1920', 'hero-0600-2880', 'hero-0600-3840', 'hero-0600-5046'])
    expect(result.removed).toEqual(BANDS_0380.map((name) => `${MEDIA_ID}/${name}`))
    expect(db.names().filter((name) => name.startsWith('hero-')).sort()).toEqual(
      ['hero-0600-1920', 'hero-0600-2880', 'hero-0600-3840', 'hero-0600-5046', 'hero-full-2400'].sort(),
    )
    expect(storage.removed).toEqual(oldKeys)
  })

  it('不是目前公開首頁主視覺的橫幅（其他媒體、首頁已沒有主視覺）一併清除', async () => {
    const { db, service } = setup()
    db.insert({ mediaId: OTHER_ID, variant: 'hero-0500-1920', storageKey: 'variants/0a/other.webp', width: 1920, height: 1440 })
    db.insert({ mediaId: OTHER_ID, variant: 'hero-full-2400', storageKey: 'variants/0a/other-full.webp', width: 2400, height: 3000 })
    await service.ensureHeroVariants(MEDIA_ID, 0.38)
    expect(db.names(OTHER_ID)).toEqual(['hero-full-2400'])

    db.home = null
    service.scheduleHomeHeroSync('測試')
    await service.whenIdle()
    expect(db.names().filter((name) => name.startsWith('hero-'))).toEqual(['hero-full-2400'])
  })

  it('產生途中另一個程序已寫入同名規格：不重複寫入，並刪除本次多出的檔案', async () => {
    const { db, storage, processor, service } = setup()
    processor.during = () => db.insert({ mediaId: MEDIA_ID, variant: 'hero-0380-1920', storageKey: 'variants/0a/by-other.webp', width: 1920, height: 1440 })
    const result = await service.ensureHeroVariants(MEDIA_ID, 0.38)
    expect(result.created).not.toContain('hero-0380-1920')
    expect(db.names().filter((name) => name === 'hero-0380-1920')).toHaveLength(1)
    const ours = storage.committed.find((key) => key.includes('/hero-0380-1920-'))
    expect(ours).toBeDefined()
    expect(storage.removed).toContain(ours)
  })

  it('媒體不存在或尚未處理完成時不產生', async () => {
    const { db, processor, service } = setup()
    expect((await service.ensureHeroVariants(OTHER_ID, 0.5)).skipped).toBe('missing')
    db.status = 'PROCESSING'
    expect((await service.ensureHeroVariants(MEDIA_ID, 0.5)).skipped).toBe('not-ready')
    expect(processor.calls).toEqual([])
  })

  it('首頁同步：排隊中的同步只排一次；開始時讀目前公開的首頁', async () => {
    const { db, processor, service } = setup()
    let open!: () => void
    processor.gate = new Promise((resolve) => (open = resolve))
    // 第一次同步開始產生 0.38 時卡住；期間連續發布兩次，只再排一次同步，且讀到最後的焦點
    service.scheduleHomeHeroSync('測試')
    await new Promise((resolve) => setImmediate(resolve))
    db.home = { mediaId: MEDIA_ID, focalY: 0.5 }
    service.scheduleHomeHeroSync('測試')
    db.home = { mediaId: MEDIA_ID, focalY: 0.7 }
    service.scheduleHomeHeroSync('測試')
    open()
    await service.whenIdle()
    expect(processor.calls.map((names) => names[0])).toEqual(['hero-0380-1920', 'hero-0700-1920'])
    expect(db.names().filter((name) => name.startsWith('hero-0'))).toEqual(['hero-0700-1920', 'hero-0700-2880', 'hero-0700-3840', 'hero-0700-5046'])
  })

  it('關閉時等進行中的工作結束，之後不再開始新工作', async () => {
    const { processor, service } = setup()
    let open!: () => void
    processor.gate = new Promise((resolve) => (open = resolve))
    const running = service.ensureHeroVariants(MEDIA_ID, 0.38)
    await new Promise((resolve) => setImmediate(resolve))
    let closed = false
    const closing = service.onModuleDestroy().then(() => (closed = true))
    await new Promise((resolve) => setImmediate(resolve))
    expect(closed).toBe(false)
    open()
    await closing
    expect((await running).created).toHaveLength(5)
    expect((await service.ensureHeroVariants(MEDIA_ID, 0.9)).skipped).toBe('closing')
    service.scheduleHomeHeroSync('測試')
    await service.whenIdle()
    expect(processor.calls).toHaveLength(1)
  })
})
