import type { PrismaService } from '../../src/database/prisma.service'
import { runInTransaction, type TransactionClient } from '../../src/database/transactions'
import type { ContentKind } from '../../src/generated/prisma/enums'
import type { AuditService } from '../../src/modules/audit/audit.service'
import { CONTENT_AUDIT_RESOURCE, SINGLETON_KEYS } from '../../src/modules/content/content-kinds'
import { toJsonInput } from '../../src/modules/content/content-mapper'
import { createRevision, replaceDraftRefs } from '../../src/modules/content/content-store'
import type {
  ContentPayload,
  DeityPayloadDto,
  HomePayloadDto,
  PriestPayloadDto,
  ServicePayloadDto,
  SiteSettingsPayloadDto,
  TemplePayloadDto,
} from '../../src/modules/content/dto/payloads.dto'
import { defaultPayload, payloadTitle, validatePayload, type JsonRecord } from '../../src/modules/content/validation/payload-validation'
import { richTextFromParagraphs } from '../../src/modules/content/validation/rich-text'
import {
  ORIGINAL_CONTACT,
  ORIGINAL_DEFAULT_DESCRIPTION,
  ORIGINAL_DEITIES,
  ORIGINAL_MAIN_DEITY_ID,
  ORIGINAL_PRIESTS,
  ORIGINAL_SERVICES,
  ORIGINAL_SITE_COPY,
  ORIGINAL_TEMPLE,
  type OriginalDeity,
  type OriginalPriest,
  type OriginalService,
} from './original-content'

/*
 * 正式初始資料（npm run db:seed）：依 (kind, key) 的穩定 key「不存在才建立」。
 * - 已存在的內容（以 key 或同 kind 的 slug 對應）一律不修改，因此再跑不會產生重複內容、版本或預約服務。
 * - 已知事實建立 SEED 來源的發布版本；神明的待審介紹只寫入草稿，發布版本的 description 為 null。
 * - 不建立任何管理員帳號；不匯入示範活動。
 * - 原資料沒有任何圖片引用；照片身分需人工指定，因此圖片欄位保持 null，由後台選圖後發布。
 */

// 同一時間只允許一個 seed 寫入（正式與示範共用）
export const SEED_LOCK_SQL = "SELECT pg_advisory_xact_lock(hashtext('nantiangong:content-seed'))"

// 單一交易內建立全部初始資料；資料量小，給較寬的逾時
export const SEED_TRANSACTION_TIMEOUT_MS = 120_000

// 多筆內容的排序與後台「發布排序」相同：10、20、30…
export function seedSortOrder(index: number): number {
  return (index + 1) * 10
}

export interface SeedDeps {
  prisma: PrismaService
  audit: AuditService
  // 寫入時間（firstPublishedAt）；測試可固定
  now?: Date
}

export type SeedOutcome = 'created' | 'existing'

export interface SeedEntryResult {
  kind: ContentKind
  key: string
  entryId: string
  outcome: SeedOutcome
  // 本次建立時是否同時建立發布版本
  published: boolean
}

export interface ContentSeedReport {
  entries: SeedEntryResult[]
  // 本次新建立的預約服務 code
  bookingServicesCreated: string[]
  // 無法補缺、需要人工確認的項目
  warnings: string[]
}

// ---------- 通用：建立或略過一筆內容 ----------

export interface EntrySpec {
  kind: ContentKind
  key: string
  // 單筆內容為 null
  slug: string | null
  // 工作草稿（寫入前驗證）
  draft: JsonRecord
  // 發布版本；null 表示只建立草稿
  published: JsonRecord | null
  // 稽核紀錄的來源標記
  source: string
}

interface ExistingEntry {
  id: string
  archivedAt: Date | null
  publishedRevisionId: string | null
}

// 以穩定 key 尋找；沒有時以同 kind 的 slug 對應（例如後台先建立了同代稱的內容），避免違反唯一限制
export async function findSeedEntry(
  tx: TransactionClient,
  kind: ContentKind,
  key: string,
  slug: string | null,
): Promise<ExistingEntry | undefined> {
  const select = { id: true, archivedAt: true, publishedRevisionId: true } as const
  const byKey = await tx.contentEntry.findUnique({ where: { kind_key: { kind, key } }, select })
  if (byKey !== null) return byKey
  if (slug === null) return undefined
  return (await tx.contentEntry.findUnique({ where: { kind_slug: { kind, slug } }, select })) ?? undefined
}

function validated(kind: ContentKind, value: JsonRecord, label: string): ContentPayload {
  const result = validatePayload(kind, value)
  if (!result.ok) throw new Error(`初始資料 ${kind}／${label} 不符合內容格式：${JSON.stringify(result.fieldErrors)}`)
  return result.payload
}

export async function ensureEntry(
  tx: TransactionClient,
  audit: AuditService,
  spec: EntrySpec,
  now: Date,
): Promise<SeedEntryResult> {
  const existing = await findSeedEntry(tx, spec.kind, spec.key, spec.slug)
  if (existing !== undefined) return { kind: spec.kind, key: spec.key, entryId: existing.id, outcome: 'existing', published: false }

  const draft = validated(spec.kind, spec.draft, `${spec.key}（草稿）`)
  const published = spec.published === null ? null : validated(spec.kind, spec.published, `${spec.key}（發布版本）`)

  const entry = await tx.contentEntry.create({
    data: { kind: spec.kind, key: spec.key, slug: spec.slug, draftPayload: toJsonInput(draft) },
    select: { id: true },
  })
  await replaceDraftRefs(tx, entry.id, draft)

  let revisionNo: number | null = null
  if (published !== null) {
    const revision = await createRevision(tx, { entryId: entry.id, payload: published, source: 'SEED', createdById: null })
    await tx.contentEntry.update({
      where: { id: entry.id },
      data: { publishedRevisionId: revision.id, firstPublishedAt: now },
    })
    revisionNo = revision.revisionNo
  }

  await audit.record(
    {
      actorId: null,
      resourceType: CONTENT_AUDIT_RESOURCE,
      resourceId: entry.id,
      action: 'content.created',
      changes: { kind: spec.kind, key: spec.key, slug: spec.slug, title: payloadTitle(draft), source: spec.source, publishedRevisionNo: revisionNo },
    },
    tx,
  )
  return { kind: spec.kind, key: spec.key, entryId: entry.id, outcome: 'created', published: published !== null }
}

// ---------- 各 kind 的 payload ----------

function withDefaults<T extends object>(kind: ContentKind, overrides: T): JsonRecord {
  return { ...defaultPayload(kind), ...overrides, kind }
}

type Fields<T> = Partial<Omit<T, 'kind'>>

function servicePayload(service: OriginalService, position: number): JsonRecord {
  const fields: Fields<ServicePayloadDto> = {
    name: service.name,
    mark: service.mark,
    tagline: service.tagline,
    sortOrder: seedSortOrder(position),
  }
  return withDefaults('SERVICE', fields)
}

export function deityPayloads(deity: OriginalDeity, position: number): { draft: JsonRecord; published: JsonRecord } {
  const base: Fields<DeityPayloadDto> = {
    name: deity.name,
    category: deity.category,
    statueCount: deity.category === 'MAIN' ? (deity.statueCount ?? null) : null,
    ancestralTemple: deity.category === 'MAIN' ? (deity.ancestralTemple ?? '') : '',
    sortOrder: seedSortOrder(position),
    // 發布版本不含任何未審閱介紹
    description: null,
  }
  const draftFields: Fields<DeityPayloadDto> =
    deity.draft === undefined ? base : { ...base, description: richTextFromParagraphs([deity.draft]) }
  return { draft: withDefaults('DEITY', draftFields), published: withDefaults('DEITY', base) }
}

function priestPayload(priest: OriginalPriest, position: number): JsonRecord {
  const fields: Fields<PriestPayloadDto> = {
    name: priest.name,
    daoName: priest.daoName,
    lineage: priest.lineage,
    sortOrder: seedSortOrder(position),
  }
  return withDefaults('PRIEST', fields)
}

function templePayload(mainDeityId: string | null): JsonRecord {
  const fields: Fields<TemplePayloadDto> = {
    name: ORIGINAL_TEMPLE.name,
    shortName: ORIGINAL_TEMPLE.shortName,
    subName: ORIGINAL_TEMPLE.subName,
    lineage: ORIGINAL_TEMPLE.lineage,
    principles: [...ORIGINAL_TEMPLE.principles],
    history: richTextFromParagraphs(ORIGINAL_SITE_COPY.templeHistory),
    mainDeityId,
  }
  return withDefaults('TEMPLE', fields)
}

function siteSettingsPayload(): JsonRecord {
  const fields: Fields<SiteSettingsPayloadDto> = {
    phoneDisplay: ORIGINAL_CONTACT.phoneDisplay,
    phoneTel: ORIGINAL_CONTACT.phoneTel,
    lineUrl: ORIGINAL_CONTACT.lineUrl,
    address: { line1: ORIGINAL_CONTACT.addressLine1, line2: ORIGINAL_CONTACT.addressLine2, floor: ORIGINAL_CONTACT.floor },
    mapQuery: ORIGINAL_CONTACT.mapQuery,
    mrt: ORIGINAL_CONTACT.mrt,
    parking: ORIGINAL_CONTACT.parking,
    openingHours: ORIGINAL_CONTACT.openingHours,
    seo: { siteTitle: ORIGINAL_TEMPLE.name, description: ORIGINAL_DEFAULT_DESCRIPTION, ogImage: null },
  }
  return withDefaults('SITE_SETTINGS', fields)
}

// 首頁：標語、說明、簡介沿用原官網文案；主視覺、宮內照片未指定（null）；CTA 為 null 時官網顯示 LINE 諮詢；
// 區塊順序沿用原首頁（預設值即同順序）；精選服務留空表示顯示全部已發布服務
function homePayload(featuredPriestIds: string[]): JsonRecord {
  const fields: Fields<HomePayloadDto> = {
    tagline: ORIGINAL_SITE_COPY.homeTagline,
    lead: ORIGINAL_SITE_COPY.homeLead,
    intro: richTextFromParagraphs(ORIGINAL_SITE_COPY.homeIntro),
    featuredPriestIds,
  }
  return withDefaults('HOME', fields)
}

// ---------- 引用 ----------

interface RefTarget {
  id: string
  // 可放進發布版本：已發布、未封存且分類正確
  publishable: boolean
}

async function resolveRef(
  tx: TransactionClient,
  kind: ContentKind,
  key: string,
  slug: string,
  accept: (payload: unknown) => boolean,
): Promise<RefTarget | undefined> {
  const found = await findSeedEntry(tx, kind, key, slug)
  if (found === undefined || found.archivedAt !== null) return undefined
  if (found.publishedRevisionId === null) return { id: found.id, publishable: false }
  const revision = await tx.contentRevision.findUnique({ where: { id: found.publishedRevisionId }, select: { payload: true } })
  return { id: found.id, publishable: revision !== null && accept(revision.payload) }
}

function isMainDeityPayload(payload: unknown): boolean {
  return typeof payload === 'object' && payload !== null && Reflect.get(payload, 'category') === 'MAIN'
}

// ---------- 預約服務 ----------

async function ensureBookingService(
  tx: TransactionClient,
  audit: AuditService,
  entryId: string,
  code: string,
  specialDateOnly: boolean,
  entryCreated: boolean,
  report: ContentSeedReport,
): Promise<void> {
  const forEntry = await tx.bookingService.findUnique({ where: { contentEntryId: entryId }, select: { id: true } })
  if (forEntry !== null) return
  const byCode = await tx.bookingService.findUnique({ where: { code }, select: { contentEntryId: true } })
  if (byCode !== null) {
    report.warnings.push(`預約服務代碼 ${code} 已被其他內容使用，未替服務內容 ${entryId} 建立預約設定`)
    return
  }
  const created = await tx.bookingService.create({
    data: { code, contentEntryId: entryId, bookingEnabled: false, specialDateOnly },
    select: { id: true },
  })
  report.bookingServicesCreated.push(code)
  // 與內容一起建立時已記在 content.created；既有內容補建時另外記錄
  if (!entryCreated) {
    await audit.record(
      {
        actorId: null,
        resourceType: 'booking_service',
        resourceId: created.id,
        action: 'booking_service.created',
        changes: { code, contentEntryId: entryId, bookingEnabled: false, specialDateOnly, source: 'db:seed' },
      },
      tx,
    )
  }
}

// ---------- 主流程 ----------

export async function runContentSeed(deps: SeedDeps): Promise<ContentSeedReport> {
  const now = deps.now ?? new Date()
  return runInTransaction(
    deps.prisma,
    async (tx) => {
      await tx.$executeRawUnsafe(SEED_LOCK_SQL)
      const report: ContentSeedReport = { entries: [], bookingServicesCreated: [], warnings: [] }
      const source = 'db:seed'

      // 服務（內容＋預約設定，預約預設關閉）
      for (const [position, service] of ORIGINAL_SERVICES.entries()) {
        const payload = servicePayload(service, position)
        const result = await ensureEntry(tx, deps.audit, { kind: 'SERVICE', key: service.slug, slug: service.slug, draft: payload, published: payload, source }, now)
        report.entries.push(result)
        await ensureBookingService(tx, deps.audit, result.entryId, service.slug, service.specialDateOnly, result.outcome === 'created', report)
      }

      // 神明：主祀、陪祀、護法
      for (const [position, deity] of ORIGINAL_DEITIES.entries()) {
        const { draft, published } = deityPayloads(deity, position)
        const result = await ensureEntry(tx, deps.audit, { kind: 'DEITY', key: deity.id, slug: deity.id, draft, published, source }, now)
        report.entries.push(result)
      }

      // 道長
      for (const [position, priest] of ORIGINAL_PRIESTS.entries()) {
        const payload = priestPayload(priest, position)
        const result = await ensureEntry(tx, deps.audit, { kind: 'PRIEST', key: priest.key, slug: priest.key, draft: payload, published: payload, source }, now)
        report.entries.push(result)
      }

      // 宮廟：主祀引用 wenheng；對象不可公開時只放進草稿
      const mainDeity = await resolveRef(tx, 'DEITY', ORIGINAL_MAIN_DEITY_ID, ORIGINAL_MAIN_DEITY_ID, isMainDeityPayload)
      if (mainDeity !== undefined && !mainDeity.publishable) {
        report.warnings.push('主祀神明 wenheng 目前未發布或不是主祀分類；宮廟資料的發布版本未設定主祀')
      }
      const templeResult = await ensureEntry(
        tx,
        deps.audit,
        {
          kind: 'TEMPLE',
          key: SINGLETON_KEYS.TEMPLE,
          slug: null,
          draft: templePayload(mainDeity?.id ?? null),
          published: templePayload(mainDeity?.publishable === true ? mainDeity.id : null),
          source,
        },
        now,
      )
      report.entries.push(templeResult)

      // 網站資訊
      const settings = siteSettingsPayload()
      const settingsResult = await ensureEntry(
        tx,
        deps.audit,
        { kind: 'SITE_SETTINGS', key: SINGLETON_KEYS.SITE_SETTINGS, slug: null, draft: settings, published: settings, source },
        now,
      )
      report.entries.push(settingsResult)

      // 首頁：精選道長引用已發布的道長
      const priests: RefTarget[] = []
      for (const priest of ORIGINAL_PRIESTS) {
        const target = await resolveRef(tx, 'PRIEST', priest.key, priest.key, () => true)
        if (target !== undefined) priests.push(target)
      }
      const homeResult = await ensureEntry(
        tx,
        deps.audit,
        {
          kind: 'HOME',
          key: SINGLETON_KEYS.HOME,
          slug: null,
          draft: homePayload(priests.map((target) => target.id)),
          published: homePayload(priests.filter((target) => target.publishable).map((target) => target.id)),
          source,
        },
        now,
      )
      report.entries.push(homeResult)

      return report
    },
    { timeoutMs: SEED_TRANSACTION_TIMEOUT_MS },
  )
}

// CLI 輸出用的摘要
export function formatContentSeedReport(report: ContentSeedReport): string[] {
  const created = report.entries.filter((entry) => entry.outcome === 'created')
  const existing = report.entries.filter((entry) => entry.outcome === 'existing')
  const lines = [
    `內容：新建立 ${created.length} 筆（其中 ${created.filter((entry) => entry.published).length} 筆含發布版本），已存在而略過 ${existing.length} 筆`,
  ]
  for (const entry of created) lines.push(`  + ${entry.kind} ${entry.key}${entry.published ? '' : '（只有草稿）'}`)
  lines.push(
    report.bookingServicesCreated.length === 0
      ? '預約服務：沒有需要新增的項目'
      : `預約服務：新增 ${report.bookingServicesCreated.join('、')}（預約預設關閉）`,
  )
  for (const warning of report.warnings) lines.push(`注意：${warning}`)
  return lines
}
