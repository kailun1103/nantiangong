import { Prisma } from '../../generated/prisma/client'
import type { ContentKind } from '../../generated/prisma/enums'
import type { PrismaService } from '../../database/prisma.service'
import type { TransactionClient } from '../../database/transactions'
import { CONTENT_AUDIT_RESOURCE, isSingletonKind } from './content-kinds'
import type { ContentUserDto } from './dto/common.dto'
import type {
  ContentEntryDetailDto,
  ContentListItemDto,
  ContentRevisionDetailDto,
  ContentRevisionListItemDto,
} from './dto/admin.dto'
import type { ContentPayload } from './dto/payloads.dto'
import { defaultPayload, jsonEquals, payloadSortOrder, payloadTitle, readPayload, toPlainJson } from './validation/payload-validation'

export const ENTRY_INCLUDE = {
  publishedRevision: { select: { id: true, revisionNo: true, createdAt: true, payload: true } },
  reviewRequestedBy: { select: { id: true, displayName: true } },
  bookingService: { select: { id: true, code: true, bookingEnabled: true, specialDateOnly: true, allowMultiSlot: true } },
} satisfies Prisma.ContentEntryInclude

export type EntryRow = Prisma.ContentEntryGetPayload<{ include: typeof ENTRY_INCLUDE }>

type Reader = PrismaService | TransactionClient

export interface LastEdit {
  user: ContentUserDto | null
  at: Date
}

// 草稿 payload；舊資料無法讀取時以預設值呈現（不應發生，寫入前都已驗證）
export function draftOf(entry: Pick<EntryRow, 'kind' | 'draftPayload'>): ContentPayload {
  return readPayload(entry.kind, entry.draftPayload) ?? fallbackPayload(entry.kind)
}

function fallbackPayload(kind: ContentKind): ContentPayload {
  const payload = readPayload(kind, defaultPayload(kind))
  if (payload === undefined) throw new Error(`無法建立 ${kind} 的預設內容`)
  return payload
}

export function publishedOf(entry: Pick<EntryRow, 'kind' | 'publishedRevision'>): ContentPayload | undefined {
  if (entry.publishedRevision === null) return undefined
  return readPayload(entry.kind, entry.publishedRevision.payload)
}

export function hasUnpublishedChanges(entry: Pick<EntryRow, 'draftPayload' | 'publishedRevision'>): boolean {
  return entry.publishedRevision === null || !jsonEquals(entry.draftPayload, entry.publishedRevision.payload)
}

// 依操作紀錄取得各筆內容的最後操作者與時間
export async function loadLastEdits(prisma: Reader, entryIds: readonly string[]): Promise<Map<string, LastEdit>> {
  const result = new Map<string, LastEdit>()
  if (entryIds.length === 0) return result
  const rows = await prisma.$queryRaw<Array<{ resource_id: string; actor_id: string | null; display_name: string | null; created_at: Date }>>(
    Prisma.sql`SELECT DISTINCT ON (a."resource_id") a."resource_id", a."actor_id"::text AS "actor_id", u."display_name", a."created_at"
      FROM "audit_logs" a LEFT JOIN "admin_users" u ON u."id" = a."actor_id"
      WHERE a."resource_type" = ${CONTENT_AUDIT_RESOURCE} AND a."resource_id" = ANY(${[...entryIds]}::text[])
      ORDER BY a."resource_id", a."created_at" DESC, a."id" DESC`,
  )
  for (const row of rows) {
    result.set(row.resource_id, {
      user: row.actor_id === null ? null : { id: row.actor_id, displayName: row.display_name ?? '' },
      at: row.created_at,
    })
  }
  return result
}

export function toListItem(entry: EntryRow, lastEdit: LastEdit | undefined): ContentListItemDto {
  const draft = draftOf(entry)
  const published = publishedOf(entry)
  return {
    id: entry.id,
    kind: entry.kind,
    key: entry.key,
    slug: entry.slug,
    title: payloadTitle(draft),
    category: draft.kind === 'DEITY' ? draft.category : null,
    date: draft.kind === 'EVENT' ? draft.date : null,
    sortOrder: payloadSortOrder(draft),
    publishedSortOrder: payloadSortOrder(published),
    published: entry.publishedRevision !== null,
    publishedRevisionNo: entry.publishedRevision?.revisionNo ?? null,
    hasUnpublishedChanges: hasUnpublishedChanges(entry),
    reviewPending: entry.reviewRequestedVersion !== null && entry.reviewRequestedVersion === entry.draftVersion,
    archivedAt: entry.archivedAt?.toISOString() ?? null,
    firstPublishedAt: entry.firstPublishedAt?.toISOString() ?? null,
    draftVersion: entry.draftVersion,
    updatedAt: entry.updatedAt.toISOString(),
    lastEditedBy: lastEdit?.user ?? null,
    lastEditedAt: lastEdit?.at.toISOString() ?? null,
  }
}

export function toDetail(entry: EntryRow, lastEdit: LastEdit | undefined): ContentEntryDetailDto {
  const draft = draftOf(entry)
  const published = publishedOf(entry)
  const singleton = isSingletonKind(entry.kind)
  return {
    id: entry.id,
    kind: entry.kind,
    key: entry.key,
    slug: entry.slug,
    slugEditable: !singleton && entry.firstPublishedAt === null,
    singleton,
    title: payloadTitle(draft),
    draftVersion: entry.draftVersion,
    draft,
    published:
      entry.publishedRevision === null || published === undefined
        ? null
        : {
            revisionId: entry.publishedRevision.id,
            revisionNo: entry.publishedRevision.revisionNo,
            publishedAt: entry.publishedRevision.createdAt.toISOString(),
            payload: published,
          },
    hasUnpublishedChanges: hasUnpublishedChanges(entry),
    review:
      entry.reviewRequestedVersion === null || entry.reviewRequestedAt === null
        ? null
        : {
            requestedVersion: entry.reviewRequestedVersion,
            requestedBy: entry.reviewRequestedBy,
            requestedAt: entry.reviewRequestedAt.toISOString(),
          },
    archivedAt: entry.archivedAt?.toISOString() ?? null,
    firstPublishedAt: entry.firstPublishedAt?.toISOString() ?? null,
    createdAt: entry.createdAt.toISOString(),
    updatedAt: entry.updatedAt.toISOString(),
    lastEditedBy: lastEdit?.user ?? null,
    lastEditedAt: lastEdit?.at.toISOString() ?? null,
    booking:
      entry.bookingService === null
        ? null
        : {
            serviceId: entry.bookingService.id,
            code: entry.bookingService.code,
            bookingEnabled: entry.bookingService.bookingEnabled,
            specialDateOnly: entry.bookingService.specialDateOnly,
            allowMultiSlot: entry.bookingService.allowMultiSlot,
          },
  }
}

export const REVISION_SELECT = {
  id: true,
  entryId: true,
  revisionNo: true,
  source: true,
  payload: true,
  createdAt: true,
  createdBy: { select: { id: true, displayName: true } },
} satisfies Prisma.ContentRevisionSelect

export type RevisionRow = Prisma.ContentRevisionGetPayload<{ select: typeof REVISION_SELECT }>

export function toRevisionListItem(kind: ContentKind, revision: RevisionRow, publishedRevisionId: string | null): ContentRevisionListItemDto {
  return {
    id: revision.id,
    revisionNo: revision.revisionNo,
    source: revision.source,
    createdBy: revision.createdBy,
    createdAt: revision.createdAt.toISOString(),
    isPublished: revision.id === publishedRevisionId,
    title: payloadTitle(readPayload(kind, revision.payload)),
  }
}

export function toRevisionDetail(kind: ContentKind, revision: RevisionRow, publishedRevisionId: string | null): ContentRevisionDetailDto {
  return {
    ...toRevisionListItem(kind, revision, publishedRevisionId),
    payload: readPayload(kind, revision.payload) ?? fallbackPayload(kind),
  }
}

// 寫入 JSONB 用：驗證後的 payload 轉成 Prisma 的 JSON 輸入
export function toJsonInput(payload: ContentPayload): Prisma.InputJsonObject {
  const plain = toPlainJson(payload)
  return toInputJsonObject(plain)
}

function toInputJsonObject(value: unknown): Prisma.InputJsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('payload 必須是物件')
  const result: Record<string, Prisma.InputJsonValue | null> = {}
  for (const [key, item] of Object.entries(value)) result[key] = toInputJsonValue(item)
  return result
}

function toInputJsonValue(value: unknown): Prisma.InputJsonValue | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.map((item) => toInputJsonValue(item))
  return toInputJsonObject(value)
}
