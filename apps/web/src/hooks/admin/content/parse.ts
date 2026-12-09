import type { components } from '@nantiangong/contracts'
import { InvalidResponseError } from '../../../lib/api/errors'
import type { ContentEntryView } from '../../../components/admin/content/model/entry'
import type { PayloadByApiKind, DeityCategory } from '../../../components/admin/content/model/payloads'
import type { EntryStatus } from '../../../components/admin/content/model/status'
import type { PublishCheck, WithdrawImpact } from '../../../components/admin/content/WorkflowActions'
import { issuesFromRaw } from '../../../components/admin/content/model/issues'
import type { FieldLabels } from '../../../components/admin/content/model/diff'
import { editPath, kindFromApi, type AnyContentKind, type ApiContentKind } from '../../../pages/admin/content/kinds'
import { parsePayload } from './parsePayload'

/* API 回應（contracts 型別）→ 後台畫面使用的資料 */

type Schemas = components['schemas']
export type ContentDetailDto = Schemas['ContentEntryDetailDto']
export type ContentListItemDto = Schemas['ContentListItemDto']
export type ContentRevisionSource = Schemas['ContentRevisionSource']

function entryStatus(dto: ContentDetailDto): EntryStatus {
  return {
    published: dto.published !== null,
    everPublished: dto.firstPublishedAt !== null,
    archived: dto.archivedAt !== null,
    hasUnpublishedChanges: dto.hasUnpublishedChanges,
    // 送審後再編輯時後端會清除送審標記；「需重新送審」由編輯頁在存檔時偵測
    review: dto.review === null ? 'none' : 'pending',
    reviewRequestedAt: dto.review?.requestedAt ?? null,
    reviewRequestedByName: dto.review?.requestedBy?.displayName ?? null,
    reviewRequestedVersion: dto.review?.requestedVersion ?? null,
    publishedAt: dto.published?.publishedAt ?? null,
    publishedRevisionNo: dto.published?.revisionNo ?? null,
  }
}

/** 詳細資料 → 編輯頁資料；種類不符視為契約錯誤 */
export function parseEntry<K extends ApiContentKind>(kind: K, dto: ContentDetailDto): ContentEntryView<PayloadByApiKind[K]> {
  if (dto.kind !== kind) throw new InvalidResponseError(`內容種類不符（預期 ${kind}）`)
  return {
    id: dto.id,
    kind: kindFromApi(kind),
    slug: dto.slug,
    slugEditable: dto.slugEditable,
    singleton: dto.singleton,
    title: dto.title,
    draft: parsePayload(kind, dto.draft),
    draftVersion: dto.draftVersion,
    publishedPayload: dto.published ? parsePayload(kind, dto.published.payload) : null,
    publishedRevisionId: dto.published?.revisionId ?? null,
    status: entryStatus(dto),
    createdAt: dto.createdAt,
    updatedAt: dto.lastEditedAt ?? dto.updatedAt,
    updatedByName: dto.lastEditedBy?.displayName ?? null,
    booking: dto.booking,
  }
}

/** 列表一列 */
export interface ContentListItem {
  id: string
  apiKind: ApiContentKind
  kind: AnyContentKind
  slug: string | null
  title: string
  category: DeityCategory | null
  date: string | null
  /** 草稿順序 */
  sortOrder: number | null
  /** 公開順序（已發布才有） */
  publishedSortOrder: number | null
  status: EntryStatus
  draftVersion: number
  updatedAt: string
  updatedByName: string | null
}

export function parseListItem(dto: ContentListItemDto): ContentListItem {
  return {
    id: dto.id,
    apiKind: dto.kind,
    kind: kindFromApi(dto.kind),
    slug: dto.slug,
    title: dto.title,
    category: dto.category,
    date: dto.date,
    sortOrder: dto.sortOrder,
    publishedSortOrder: dto.publishedSortOrder,
    status: {
      published: dto.published,
      everPublished: dto.firstPublishedAt !== null,
      archived: dto.archivedAt !== null,
      hasUnpublishedChanges: dto.hasUnpublishedChanges,
      review: dto.reviewPending ? 'pending' : 'none',
      publishedRevisionNo: dto.publishedRevisionNo,
    },
    draftVersion: dto.draftVersion,
    updatedAt: dto.lastEditedAt ?? dto.updatedAt,
    updatedByName: dto.lastEditedBy?.displayName ?? null,
  }
}

export const REVISION_SOURCE_LABELS: Record<ContentRevisionSource, string> = {
  SEED: '初始資料',
  CHECKPOINT: '手動儲存',
  SUBMIT: '送審',
  PUBLISH: '發布',
  ORDER: '發布排序',
}

export interface RevisionListItem {
  id: string
  revisionNo: number
  source: ContentRevisionSource
  createdByName: string | null
  createdAt: string
  /** 目前的公開版本 */
  isPublished: boolean
  title: string
}

export interface RevisionDetail<P> extends RevisionListItem {
  payload: P
}

export function parseRevision(dto: Schemas['ContentRevisionListItemDto']): RevisionListItem {
  return {
    id: dto.id,
    revisionNo: dto.revisionNo,
    source: dto.source,
    createdByName: dto.createdBy?.displayName ?? null,
    createdAt: dto.createdAt,
    isPublished: dto.isPublished,
    title: dto.title,
  }
}

export function parseRevisionDetail<K extends ApiContentKind>(kind: K, dto: Schemas['ContentRevisionDetailDto']): RevisionDetail<PayloadByApiKind[K]> {
  return { ...parseRevision(dto), payload: parsePayload(kind, dto.payload) }
}

export function parsePublishCheck(dto: Schemas['ContentPublishCheckDto'], labels: FieldLabels): PublishCheck {
  return { ok: dto.ok, unchanged: dto.unchanged, issues: issuesFromRaw(dto.issues, labels) }
}

export function parseImpact(dto: Schemas['ContentImpactDto']): WithdrawImpact {
  return {
    futureActiveAppointments: dto.futureActiveAppointments,
    references: dto.publicReferences.map((reference) => {
      const kind = kindFromApi(reference.kind)
      return { label: reference.label, title: reference.title, href: editPath(kind, reference.entryId) }
    }),
  }
}
