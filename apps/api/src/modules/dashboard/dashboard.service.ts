import { Injectable, Logger } from '@nestjs/common'
import { Prisma } from '../../generated/prisma/client'
import { ContentKind } from '../../generated/prisma/enums'
import { AppError } from '../../common/errors/app-error'
import { DEFAULT_ERROR_MESSAGES } from '../../common/errors/error-codes'
import { taipeiDayRange, taipeiToday } from '../../common/time/taipei-time'
import { isDatabaseUnavailableError } from '../../database/database-errors'
import { PrismaService } from '../../database/prisma.service'
import { appointmentWithSlot, OVERDUE_MS, toListItem } from '../appointments/appointment-mapper'
import { loadServiceSummaries } from '../booking-services/booking-rules'
import { isSingletonKind, KIND_LABELS } from '../content/content-kinds'
import type {
  DashboardAppointmentsDto,
  DashboardContentDto,
  DashboardContentItemDto,
  DashboardDto,
  DashboardSectionErrorDto,
} from './dto/dashboard.dto'

const TODAY_ITEMS_LIMIT = 20
const UPCOMING_CONFIRMED_LIMIT = 5
const CONTENT_ITEMS_LIMIT = 5

interface Section<T> {
  data: T | null
  error: DashboardSectionErrorDto | null
}

interface ContentItemRow {
  entry_id: string
  kind: string
  // payload 中的 name／title（空字串視為沒有）與 slug；標題在 toContentItem 決定
  payload_title: string | null
  slug: string | null
  at: Date | null
}

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name)

  constructor(private readonly prisma: PrismaService) {}

  // 預約與內容兩區分別查詢；單區失敗只影響該區
  async get(now: Date = new Date()): Promise<DashboardDto> {
    const [appointments, content] = await Promise.all([
      this.section('appointments', () => this.appointmentsSummary(now)),
      this.section('content', () => this.contentSummary()),
    ])
    return { generatedAt: now.toISOString(), appointments, content }
  }

  private async section<T>(name: string, load: () => Promise<T>): Promise<Section<T>> {
    try {
      return { data: await load(), error: null }
    } catch (error) {
      // 記錄完整錯誤供排查，回應只帶錯誤碼與訊息
      this.logger.error(`總覽「${name}」區塊查詢失敗`, error instanceof Error ? error.stack : String(error))
      return { data: null, error: toSectionError(error) }
    }
  }

  private async appointmentsSummary(now: Date): Promise<DashboardAppointmentsDto> {
    const today = taipeiToday(now)
    const range = taipeiDayRange(today)
    const todayWhere = { slot: { startsAt: { gte: range.start, lt: range.end } } } satisfies Prisma.AppointmentWhereInput
    const overdueBefore = new Date(now.getTime() - OVERDUE_MS)

    const [todayCount, todayRows, pendingCount, overdueCount, upcomingRows, services] = await Promise.all([
      this.prisma.appointment.count({ where: todayWhere }),
      this.prisma.appointment.findMany({
        where: todayWhere,
        include: appointmentWithSlot,
        orderBy: [{ slot: { startsAt: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
        take: TODAY_ITEMS_LIMIT,
      }),
      this.prisma.appointment.count({ where: { status: 'PENDING', personalDataErasedAt: null } }),
      this.prisma.appointment.count({ where: { status: 'PENDING', personalDataErasedAt: null, createdAt: { lte: overdueBefore } } }),
      this.prisma.appointment.findMany({
        where: { status: 'CONFIRMED', endSlot: { endsAt: { gt: now } } },
        include: appointmentWithSlot,
        orderBy: [{ slot: { startsAt: 'asc' } }, { id: 'asc' }],
        take: UPCOMING_CONFIRMED_LIMIT,
      }),
      loadServiceSummaries(this.prisma),
    ])
    const serviceById = new Map(services.map((service) => [service.id, service]))
    return {
      today,
      todayCount,
      todayItems: todayRows.map((row) => toListItem(row, serviceById, now)),
      pendingCount,
      overdueCount,
      upcomingConfirmed: upcomingRows.map((row) => toListItem(row, serviceById, now)),
    }
  }

  // 直接查 content_entries／content_revisions（內容模組平行開發，不依賴其 service）
  private async contentSummary(): Promise<DashboardContentDto> {
    const [countRows, pendingRows, publishedRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "count" FROM "content_entries"
        WHERE "review_requested_version" IS NOT NULL AND "archived_at" IS NULL
      `),
      this.prisma.$queryRaw<ContentItemRow[]>(Prisma.sql`
        SELECT ce."id"::text AS "entry_id", ce."kind"::text AS "kind",
          COALESCE(NULLIF(ce."draft_payload"->>'name', ''), NULLIF(ce."draft_payload"->>'title', '')) AS "payload_title",
          ce."slug" AS "slug",
          ce."review_requested_at" AS "at"
        FROM "content_entries" ce
        WHERE ce."review_requested_version" IS NOT NULL AND ce."archived_at" IS NULL
        ORDER BY ce."review_requested_at" DESC NULLS LAST, ce."id" ASC
        LIMIT ${CONTENT_ITEMS_LIMIT}
      `),
      this.prisma.$queryRaw<ContentItemRow[]>(Prisma.sql`
        SELECT ce."id"::text AS "entry_id", ce."kind"::text AS "kind",
          COALESCE(NULLIF(pr."payload"->>'name', ''), NULLIF(pr."payload"->>'title', '')) AS "payload_title",
          ce."slug" AS "slug",
          pr."created_at" AS "at"
        FROM "content_entries" ce
        JOIN "content_revisions" pr ON pr."id" = ce."published_revision_id"
        WHERE ce."archived_at" IS NULL
        ORDER BY pr."created_at" DESC, ce."id" ASC
        LIMIT ${CONTENT_ITEMS_LIMIT}
      `),
    ])
    return {
      pendingReviewCount: countRows[0]?.count ?? 0,
      pendingReview: pendingRows.flatMap(toContentItem),
      recentPublished: publishedRows.flatMap(toContentItem),
    }
  }
}

function toContentItem(row: ContentItemRow): DashboardContentItemDto[] {
  const kind = Object.values(ContentKind).find((candidate) => candidate === row.kind)
  if (kind === undefined || row.at === null) return []
  return [{ entryId: row.entry_id, kind, title: contentTitle(kind, row), at: row.at.toISOString() }]
}

// 給人看的標題：單筆內容（首頁、宮廟資料、網站資訊）用種類名稱，不顯示內部 key；
// 多筆內容用名稱／標題，缺少時退回 slug，再退回種類名稱
function contentTitle(kind: ContentKind, row: ContentItemRow): string {
  if (isSingletonKind(kind)) return KIND_LABELS[kind]
  return row.payload_title ?? row.slug ?? KIND_LABELS[kind]
}

function toSectionError(error: unknown): DashboardSectionErrorDto {
  if (error instanceof AppError) return { code: error.code, message: error.message }
  if (isDatabaseUnavailableError(error)) {
    return { code: 'DEPENDENCY_UNAVAILABLE', message: DEFAULT_ERROR_MESSAGES.DEPENDENCY_UNAVAILABLE }
  }
  return { code: 'INTERNAL_ERROR', message: DEFAULT_ERROR_MESSAGES.INTERNAL_ERROR }
}
