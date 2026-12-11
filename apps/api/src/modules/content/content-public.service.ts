import { Injectable, Logger } from '@nestjs/common'
import { AppError } from '../../common/errors/app-error'
import { taipeiToday } from '../../common/time/taipei-time'
import { PrismaService } from '../../database/prisma.service'
import type { ContentKind } from '../../generated/prisma/enums'
import { SINGLETON_KEYS } from './content-kinds'
import { loadPublicMedia } from './content-media'
import { bySortOrder, eventStart, mediaIdsOf, PublicMapper, type PublicEntry } from './content-public.mapper'
import type {
  ContentPayload,
  DeityPayloadDto,
  EventPayloadDto,
  HomePayloadDto,
  PriestPayloadDto,
  ServicePayloadDto,
  SiteSettingsPayloadDto,
  TemplePayloadDto,
} from './dto/payloads.dto'
import type {
  PublicDeitiesDto,
  PublicEventDetailDto,
  PublicEventListDto,
  PublicEventSummaryDto,
  PublicPriestDto,
  PublicServiceBookingDto,
  PublicServiceDetailDto,
  PublicServiceSummaryDto,
  PublicSiteDto,
} from './dto/public.dto'
import { readPayload } from './validation/payload-validation'

interface PublishedRow {
  id: string
  slug: string | null
  payload: ContentPayload | undefined
  booking: PublicServiceBookingDto | null
}

export interface SingletonPayloads {
  home: HomePayloadDto
  temple: TemplePayloadDto
  settings: SiteSettingsPayloadDto
}

// 官網公開內容：只讀 published_revision 指向的版本；未發布、已下架、已封存都不出現
@Injectable()
export class ContentPublicService {
  private readonly logger = new Logger(ContentPublicService.name)

  constructor(private readonly prisma: PrismaService) {}

  async site(): Promise<PublicSiteDto> {
    const singletons = await this.publishedSingletons()
    if (singletons === undefined) throw new AppError('NOT_FOUND', '網站資料尚未初始化或尚未發布')
    return this.buildSite(singletons, new Date())
  }

  // 整站資料；預覽時可傳入草稿替換其中一部分
  async buildSite(singletons: SingletonPayloads, now: Date): Promise<PublicSiteDto> {
    const { home, temple } = singletons
    const [deityRows, serviceRows, priestRows] = await Promise.all([
      temple.mainDeityId === null ? Promise.resolve([]) : this.published('DEITY', { ids: [temple.mainDeityId] }),
      this.published('SERVICE', home.featuredServiceIds.length > 0 ? { ids: home.featuredServiceIds } : {}),
      home.featuredPriestIds.length > 0 ? this.published('PRIEST', { ids: home.featuredPriestIds }) : Promise.resolve([]),
    ])
    const deities = pick(deityRows, isDeity).filter((entry) => entry.payload.category === 'MAIN')
    const services = pickServices(serviceRows)
    const priests = pick(priestRows, isPriest)

    const media = await loadPublicMedia(
      this.prisma,
      mediaIdsOf([home, temple, singletons.settings, ...deities.map((e) => e.payload), ...services.map((e) => e.entry.payload), ...priests.map((e) => e.payload)]),
    )
    const mapper = new PublicMapper(media, now)
    const featuredServices =
      home.featuredServiceIds.length > 0
        ? orderByIds(services, home.featuredServiceIds, (item) => item.entry.id).map((item) => mapper.serviceSummary(item.entry, item.booking))
        : services.map((item) => mapper.serviceSummary(item.entry, item.booking)).sort(bySortOrder)
    const featuredPriests = orderByIds(priests, home.featuredPriestIds, (entry) => entry.id).map((entry) => mapper.priest(entry))
    const mainDeity = deities.length > 0 ? mapper.deity(deities[0]) : null
    return mapper.site({ home, temple, settings: singletons.settings, mainDeity, featuredServices, featuredPriests })
  }

  async services(): Promise<PublicServiceSummaryDto[]> {
    const services = pickServices(await this.published('SERVICE'))
    const mapper = await this.mapperFor(services.map((item) => item.entry.payload))
    return services.map((item) => mapper.serviceSummary(item.entry, item.booking)).sort(bySortOrder)
  }

  async service(slug: string): Promise<PublicServiceDetailDto> {
    const [item] = pickServices(await this.published('SERVICE', { slug }))
    if (item === undefined) throw new AppError('NOT_FOUND', '找不到此服務')
    const mapper = await this.mapperFor([item.entry.payload])
    return mapper.serviceDetail(item.entry, item.booking)
  }

  async events(): Promise<PublicEventListDto> {
    const now = new Date()
    const events = pick(await this.published('EVENT'), isEvent)
    const mapper = await this.mapperFor(
      events.map((entry) => entry.payload),
      now,
    )
    const today = taipeiToday(now)
    const items = events.map((entry) => ({ entry, summary: mapper.eventSummary(entry, today) }))
    const startOf = (item: (typeof items)[number]): number => eventStart(item.summary.date, item.summary.startTime).getTime()
    const tieBreak = (a: (typeof items)[number], b: (typeof items)[number]): number =>
      a.entry.payload.sortOrder - b.entry.payload.sortOrder || a.entry.slug.localeCompare(b.entry.slug)
    const upcoming = items.filter((item) => item.summary.upcoming).sort((a, b) => startOf(a) - startOf(b) || tieBreak(a, b))
    const past = items.filter((item) => !item.summary.upcoming).sort((a, b) => startOf(b) - startOf(a) || tieBreak(a, b))
    const strip = (list: typeof items): PublicEventSummaryDto[] => list.map((item) => item.summary)
    return { upcoming: strip(upcoming), past: strip(past) }
  }

  async event(slug: string): Promise<PublicEventDetailDto> {
    const [entry] = pick(await this.published('EVENT', { slug }), isEvent)
    if (entry === undefined) throw new AppError('NOT_FOUND', '找不到此活動')
    const now = new Date()
    const mapper = await this.mapperFor([entry.payload], now)
    return mapper.eventDetail(entry, taipeiToday(now))
  }

  async deities(): Promise<PublicDeitiesDto> {
    const deities = pick(await this.published('DEITY'), isDeity)
    const mapper = await this.mapperFor(deities.map((entry) => entry.payload))
    const all = deities.map((entry) => mapper.deity(entry)).sort(bySortOrder)
    return {
      main: all.filter((deity) => deity.category === 'MAIN'),
      companions: all.filter((deity) => deity.category === 'COMPANION'),
      guardians: all.filter((deity) => deity.category === 'GUARDIAN'),
    }
  }

  async priests(): Promise<PublicPriestDto[]> {
    const priests = pick(await this.published('PRIEST'), isPriest)
    const mapper = await this.mapperFor(priests.map((entry) => entry.payload))
    return priests.map((entry) => mapper.priest(entry)).sort(bySortOrder)
  }

  async mapperFor(payloads: ContentPayload[], now: Date = new Date()): Promise<PublicMapper> {
    return new PublicMapper(await loadPublicMedia(this.prisma, mediaIdsOf(payloads)), now)
  }

  // 已發布（且未封存）的單筆內容；任一缺少時回傳 undefined
  async publishedSingletons(): Promise<SingletonPayloads | undefined> {
    const rows = await this.prisma.contentEntry.findMany({
      where: {
        OR: [
          { kind: 'HOME', key: SINGLETON_KEYS.HOME },
          { kind: 'TEMPLE', key: SINGLETON_KEYS.TEMPLE },
          { kind: 'SITE_SETTINGS', key: SINGLETON_KEYS.SITE_SETTINGS },
        ],
        archivedAt: null,
      },
      select: { kind: true, publishedRevision: { select: { payload: true } } },
    })
    let home: HomePayloadDto | undefined
    let temple: TemplePayloadDto | undefined
    let settings: SiteSettingsPayloadDto | undefined
    for (const row of rows) {
      if (row.publishedRevision === null) continue
      const payload = readPayload(row.kind, row.publishedRevision.payload)
      if (payload?.kind === 'HOME') home = payload
      else if (payload?.kind === 'TEMPLE') temple = payload
      else if (payload?.kind === 'SITE_SETTINGS') settings = payload
    }
    if (home === undefined || temple === undefined || settings === undefined) return undefined
    return { home, temple, settings }
  }

  // 已發布的多筆內容（可依 id 或 slug 篩選）
  async published(kind: ContentKind, filter: { ids?: readonly string[]; slug?: string } = {}): Promise<PublishedRow[]> {
    const rows = await this.prisma.contentEntry.findMany({
      where: {
        kind,
        archivedAt: null,
        publishedRevisionId: { not: null },
        ...(filter.ids === undefined ? {} : { id: { in: filter.ids.map((id) => id.toLowerCase()) } }),
        ...(filter.slug === undefined ? {} : { slug: filter.slug }),
      },
      select: {
        id: true,
        slug: true,
        publishedRevision: { select: { payload: true } },
        bookingService: { select: { id: true, bookingEnabled: true, specialDateOnly: true, allowMultiSlot: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })
    return rows.map((row) => {
      const payload = row.publishedRevision === null ? undefined : readPayload(kind, row.publishedRevision.payload)
      if (payload === undefined) this.logger.warn(`內容 ${row.id} 的公開版本無法讀取，已略過`)
      return {
        id: row.id,
        slug: row.slug,
        payload,
        booking:
          row.bookingService === null
            ? null
            : {
                serviceId: row.bookingService.id,
                enabled: row.bookingService.bookingEnabled,
                specialDateOnly: row.bookingService.specialDateOnly,
                allowMultiSlot: row.bookingService.allowMultiSlot,
              },
      }
    })
  }
}

// ---------- 型別篩選 ----------

function isEvent(payload: ContentPayload): payload is EventPayloadDto {
  return payload.kind === 'EVENT'
}
function isDeity(payload: ContentPayload): payload is DeityPayloadDto {
  return payload.kind === 'DEITY'
}
function isPriest(payload: ContentPayload): payload is PriestPayloadDto {
  return payload.kind === 'PRIEST'
}
function isService(payload: ContentPayload): payload is ServicePayloadDto {
  return payload.kind === 'SERVICE'
}

export function pick<P extends ContentPayload>(rows: readonly PublishedRow[], guard: (payload: ContentPayload) => payload is P): Array<PublicEntry<P>> {
  const result: Array<PublicEntry<P>> = []
  for (const row of rows) {
    if (row.payload === undefined || row.slug === null || !guard(row.payload)) continue
    result.push({ id: row.id, slug: row.slug, payload: row.payload })
  }
  return result
}

function pickServices(rows: readonly PublishedRow[]): Array<{ entry: PublicEntry<ServicePayloadDto>; booking: PublicServiceBookingDto }> {
  const result: Array<{ entry: PublicEntry<ServicePayloadDto>; booking: PublicServiceBookingDto }> = []
  for (const row of rows) {
    if (row.payload === undefined || row.slug === null || row.booking === null || !isService(row.payload)) continue
    result.push({ entry: { id: row.id, slug: row.slug, payload: row.payload }, booking: row.booking })
  }
  return result
}

function orderByIds<T>(items: readonly T[], ids: readonly string[], idOf: (item: T) => string): T[] {
  const byId = new Map(items.map((item) => [idOf(item).toLowerCase(), item]))
  const result: T[] = []
  for (const id of ids) {
    const item = byId.get(id.toLowerCase())
    if (item !== undefined) result.push(item)
  }
  return result
}
