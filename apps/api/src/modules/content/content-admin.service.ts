import { Injectable } from '@nestjs/common'
import { AppError } from '../../common/errors/app-error'
import { PaginationQueryDto, toSkipTake } from '../../common/http/pagination.dto'
import { type PaginatedResponse, paginated } from '../../common/http/responses'
import { Prisma } from '../../generated/prisma/client'
import type { ContentKind } from '../../generated/prisma/enums'
import { PrismaService } from '../../database/prisma.service'
import type { TransactionClient } from '../../database/transactions'
import { isSingletonKind, KIND_LABELS, SINGLETON_KEYS } from './content-kinds'
import {
  ENTRY_INCLUDE,
  type EntryRow,
  loadLastEdits,
  REVISION_SELECT,
  toDetail,
  toListItem,
  toRevisionDetail,
  toRevisionListItem,
} from './content-mapper'
import { describeRefField } from './content-refs'
import type {
  ContentEntryDetailDto,
  ContentImpactDto,
  ContentListItemDto,
  ContentListQueryDto,
  ContentReferenceDto,
  ContentRevisionDetailDto,
  ContentRevisionListItemDto,
} from './dto/admin.dto'
import { payloadTitle, readPayload } from './validation/payload-validation'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Reader = PrismaService | TransactionClient

// 後台內容的讀取：列表、詳細、版本、影響範圍
@Injectable()
export class ContentAdminService {
  constructor(private readonly prisma: PrismaService) {}

  async list(kind: ContentKind, query: ContentListQueryDto): Promise<PaginatedResponse<ContentListItemDto>> {
    const where = buildListWhere(kind, query)
    const orderBy = buildListOrder(kind, query)
    const { skip, take } = toSkipTake(query)
    const [countRow] = await this.prisma.$queryRaw<Array<{ total: number }>>(
      Prisma.sql`SELECT COUNT(*)::int AS "total" FROM "content_entries" e
        LEFT JOIN "content_revisions" r ON r."id" = e."published_revision_id" WHERE ${where}`,
    )
    const idRows = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`SELECT e."id"::text AS "id" FROM "content_entries" e
        LEFT JOIN "content_revisions" r ON r."id" = e."published_revision_id"
        WHERE ${where} ORDER BY ${orderBy} LIMIT ${take} OFFSET ${skip}`,
    )
    const ids = idRows.map((row) => row.id)
    const entries = await this.prisma.contentEntry.findMany({ where: { id: { in: ids } }, include: ENTRY_INCLUDE })
    const byId = new Map(entries.map((entry) => [entry.id, entry]))
    const lastEdits = await loadLastEdits(this.prisma, ids)
    const items: ContentListItemDto[] = []
    for (const id of ids) {
      const entry = byId.get(id)
      if (entry !== undefined) items.push(toListItem(entry, lastEdits.get(id)))
    }
    return paginated(items, { page: query.page, pageSize: query.pageSize, total: countRow?.total ?? 0 })
  }

  async detail(kind: ContentKind, idParam: string): Promise<ContentEntryDetailDto> {
    const entry = await this.findEntry(this.prisma, kind, idParam)
    return this.toDetailDto(this.prisma, entry)
  }

  async toDetailDto(reader: Reader, entry: EntryRow): Promise<ContentEntryDetailDto> {
    const lastEdits = await loadLastEdits(reader, [entry.id])
    return toDetail(entry, lastEdits.get(entry.id))
  }

  async detailById(reader: Reader, id: string): Promise<ContentEntryDetailDto> {
    const entry = await reader.contentEntry.findUnique({ where: { id }, include: ENTRY_INCLUDE })
    if (entry === null) throw new AppError('NOT_FOUND', '找不到此內容')
    return this.toDetailDto(reader, entry)
  }

  async listItemsByIds(reader: Reader, ids: readonly string[]): Promise<ContentListItemDto[]> {
    const entries = await reader.contentEntry.findMany({ where: { id: { in: [...ids] } }, include: ENTRY_INCLUDE })
    const byId = new Map(entries.map((entry) => [entry.id, entry]))
    const lastEdits = await loadLastEdits(reader, ids)
    const items: ContentListItemDto[] = []
    for (const id of ids) {
      const entry = byId.get(id)
      if (entry !== undefined) items.push(toListItem(entry, lastEdits.get(id)))
    }
    return items
  }

  async revisions(kind: ContentKind, idParam: string, query: PaginationQueryDto): Promise<PaginatedResponse<ContentRevisionListItemDto>> {
    const entry = await this.findEntry(this.prisma, kind, idParam)
    const { skip, take } = toSkipTake(query)
    const [total, rows] = await Promise.all([
      this.prisma.contentRevision.count({ where: { entryId: entry.id } }),
      this.prisma.contentRevision.findMany({
        where: { entryId: entry.id },
        select: REVISION_SELECT,
        orderBy: [{ revisionNo: 'desc' }],
        skip,
        take,
      }),
    ])
    return paginated(
      rows.map((row) => toRevisionListItem(kind, row, entry.publishedRevisionId)),
      { page: query.page, pageSize: query.pageSize, total },
    )
  }

  async revision(kind: ContentKind, idParam: string, revisionId: string): Promise<ContentRevisionDetailDto> {
    const entry = await this.findEntry(this.prisma, kind, idParam)
    if (!UUID_PATTERN.test(revisionId)) throw new AppError('NOT_FOUND', '找不到此版本')
    const row = await this.prisma.contentRevision.findFirst({
      where: { id: revisionId.toLowerCase(), entryId: entry.id },
      select: REVISION_SELECT,
    })
    if (row === null) throw new AppError('NOT_FOUND', '找不到此版本')
    return toRevisionDetail(kind, row, entry.publishedRevisionId)
  }

  async impact(kind: ContentKind, idParam: string): Promise<ContentImpactDto> {
    const entry = await this.findEntry(this.prisma, kind, idParam)
    const [publicReferences, futureActiveAppointments] = await Promise.all([
      this.publicReferences(this.prisma, entry.id),
      entry.bookingService === null ? Promise.resolve(null) : this.futureActiveAppointments(this.prisma, entry.bookingService.id),
    ])
    return { publicReferences, futureActiveAppointments }
  }

  // 目前公開版本（未封存的來源）對此項的引用
  async publicReferences(reader: Reader, targetEntryId: string): Promise<ContentReferenceDto[]> {
    const rows = await reader.contentEntryRef.findMany({
      where: {
        targetEntryId,
        scope: 'REVISION',
        entry: { archivedAt: null, publishedRevisionId: { not: null } },
      },
      select: {
        fieldPath: true,
        revisionId: true,
        entry: { select: { id: true, kind: true, publishedRevisionId: true, publishedRevision: { select: { payload: true } } } },
      },
      orderBy: [{ entryId: 'asc' }, { fieldPath: 'asc' }],
    })
    return rows
      .filter((row) => row.revisionId !== null && row.revisionId === row.entry.publishedRevisionId)
      .map((row) => {
        const payload = row.entry.publishedRevision === null ? undefined : readPayload(row.entry.kind, row.entry.publishedRevision.payload)
        const title = payloadTitle(payload)
        return {
          entryId: row.entry.id,
          kind: row.entry.kind,
          title,
          fieldPath: row.fieldPath,
          label: referenceLabel(row.entry.kind, row.fieldPath, title),
        }
      })
  }

  // 永久刪除前：其他內容的目前草稿或目前公開版本對此項的引用（只在舊版本出現的引用不算）。
  // 說明後綴「（草稿）」或「（公開版本）」區分來源；同一來源、欄位、範圍只列一次
  async blockingReferences(reader: Reader, targetEntryId: string): Promise<ContentReferenceDto[]> {
    const rows = await reader.contentEntryRef.findMany({
      where: { targetEntryId, entryId: { not: targetEntryId } },
      select: {
        scope: true,
        fieldPath: true,
        revisionId: true,
        entry: {
          select: { id: true, kind: true, draftPayload: true, publishedRevisionId: true, publishedRevision: { select: { payload: true } } },
        },
      },
      orderBy: [{ entryId: 'asc' }, { fieldPath: 'asc' }, { scope: 'asc' }],
    })
    const seen = new Set<string>()
    const references: ContentReferenceDto[] = []
    for (const row of rows) {
      const draft = row.scope === 'DRAFT'
      if (!draft && (row.revisionId === null || row.revisionId !== row.entry.publishedRevisionId)) continue
      const key = `${row.entry.id}|${row.fieldPath}|${row.scope}`
      if (seen.has(key)) continue
      seen.add(key)
      const source = draft ? row.entry.draftPayload : row.entry.publishedRevision?.payload
      const title = payloadTitle(source === undefined ? undefined : readPayload(row.entry.kind, source))
      references.push({
        entryId: row.entry.id,
        kind: row.entry.kind,
        title,
        fieldPath: row.fieldPath,
        label: `${referenceLabel(row.entry.kind, row.fieldPath, title)}${draft ? '（草稿）' : '（公開版本）'}`,
      })
    }
    return references
  }

  // 尚未結束的有效預約數：PENDING、CONFIRMED（以最後一個時段的結束判斷，連續多個時段的預約進行到一半也算）
  async futureActiveAppointments(reader: Reader, bookingServiceId: string, now: Date = new Date()): Promise<number> {
    return reader.appointment.count({
      where: { serviceId: bookingServiceId, status: { in: ['PENDING', 'CONFIRMED'] }, endSlot: { endsAt: { gt: now } } },
    })
  }

  // 依路徑參數找到內容；種類不符或不存在都回 404。單筆種類可用 singleton 代替 id
  async findEntry(reader: Reader, kind: ContentKind, idParam: string): Promise<EntryRow> {
    const id = await this.resolveId(reader, kind, idParam)
    const entry = await reader.contentEntry.findUnique({ where: { id }, include: ENTRY_INCLUDE })
    if (entry === null || entry.kind !== kind) throw new AppError('NOT_FOUND', '找不到此內容')
    return entry
  }

  async resolveId(reader: Reader, kind: ContentKind, idParam: string): Promise<string> {
    if (idParam === 'singleton' && isSingletonKind(kind)) {
      const row = await reader.contentEntry.findUnique({ where: { kind_key: { kind, key: SINGLETON_KEYS[kind] } }, select: { id: true } })
      if (row === null) throw new AppError('NOT_FOUND', '此內容尚未初始化，請先執行 npm run db:seed')
      return row.id
    }
    if (!UUID_PATTERN.test(idParam)) throw new AppError('NOT_FOUND', '找不到此內容')
    return idParam.toLowerCase()
  }
}

// 引用來源的說明；單筆內容的欄位說明已含種類名稱（例如「首頁的精選道長」），不再重複種類與標題
function referenceLabel(kind: ContentKind, fieldPath: string, title: string): string {
  const field = describeRefField(kind, fieldPath)
  return isSingletonKind(kind) ? field : `${field}（${KIND_LABELS[kind]}：${title}）`
}

// ---------- 列表 SQL ----------

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

function buildListWhere(kind: ContentKind, query: ContentListQueryDto): Prisma.Sql {
  const conditions: Prisma.Sql[] = [Prisma.sql`e."kind" = ${kind}::"content_kind"`]
  conditions.push(query.archived === true ? Prisma.sql`e."archived_at" IS NOT NULL` : Prisma.sql`e."archived_at" IS NULL`)
  const q = query.q?.trim()
  if (q !== undefined && q !== '') {
    const pattern = `%${escapeLike(q)}%`
    conditions.push(
      Prisma.sql`(COALESCE(e."draft_payload"->>'name', e."draft_payload"->>'title', '') ILIKE ${pattern}
        OR COALESCE(e."slug", '') ILIKE ${pattern})`,
    )
  }
  if (query.status === 'PUBLISHED') conditions.push(Prisma.sql`e."published_revision_id" IS NOT NULL`)
  if (query.status === 'UNPUBLISHED') conditions.push(Prisma.sql`e."published_revision_id" IS NULL`)
  if (query.hasUnpublishedChanges !== undefined) {
    conditions.push(
      query.hasUnpublishedChanges
        ? Prisma.sql`r."payload" IS DISTINCT FROM e."draft_payload"`
        : Prisma.sql`r."payload" IS NOT DISTINCT FROM e."draft_payload"`,
    )
  }
  if (query.pendingReview !== undefined) {
    conditions.push(
      query.pendingReview
        ? Prisma.sql`e."review_requested_version" = e."draft_version"`
        : Prisma.sql`e."review_requested_version" IS DISTINCT FROM e."draft_version"`,
    )
  }
  if (query.category !== undefined) conditions.push(Prisma.sql`e."draft_payload"->>'category' = ${query.category}`)
  if (query.dateFrom !== undefined) conditions.push(Prisma.sql`e."draft_payload"->>'date' >= ${query.dateFrom}`)
  if (query.dateTo !== undefined) conditions.push(Prisma.sql`e."draft_payload"->>'date' <= ${query.dateTo}`)
  return Prisma.join(conditions, ' AND ')
}

function buildListOrder(kind: ContentKind, query: ContentListQueryDto): Prisma.Sql {
  const sort = query.sort ?? (kind === 'EVENT' ? 'date' : 'order')
  const defaultDirection = sort === 'updatedAt' || sort === 'date' ? 'desc' : 'asc'
  const direction = Prisma.raw((query.order ?? defaultDirection) === 'desc' ? 'DESC' : 'ASC')
  let primary: Prisma.Sql
  switch (sort) {
    case 'updatedAt':
      primary = Prisma.sql`e."updated_at" ${direction}`
      break
    case 'title':
      primary = Prisma.sql`COALESCE(e."draft_payload"->>'name', e."draft_payload"->>'title', '') ${direction}`
      break
    case 'date':
      primary = Prisma.sql`e."draft_payload"->>'date' ${direction} NULLS LAST, e."draft_payload"->>'startTime' ${direction} NULLS FIRST`
      break
    default:
      primary = Prisma.sql`(e."draft_payload"->>'sortOrder')::int ${direction} NULLS LAST`
  }
  return Prisma.sql`${primary}, e."created_at" ASC, e."id" ASC`
}
