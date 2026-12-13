import type { D1Database } from '@cloudflare/workers-types'
import type { ContentPayload } from '../../apps/api/src/modules/content/dto/payloads.dto'
import { collectMediaRefs, collectEntryRefs } from '../../apps/api/src/modules/content/content-refs'
type Kind = ContentPayload['kind']
export const kinds = ['HOME', 'TEMPLE', 'SITE_SETTINGS', 'SERVICE', 'EVENT', 'PRIEST', 'DEITY']
export const singleton = (kind: string) => ['HOME', 'TEMPLE', 'SITE_SETTINGS'].includes(kind)
export function title(p: ContentPayload) {
  if ('name' in p) return p.name
  if (p.kind === 'EVENT') return p.title
  return p.kind === 'HOME' ? '首頁' : '網站資訊與 SEO'
}
export interface Row {
  id: string
  kind: Kind
  slug: string | null
  draft: string
  version: number
  published_id: string | null
  published: string | null
  num: number
  published_at: string
  first_published: string | null
  archived: string | null
  updated: string
  created: string
  author: string | null
  review: string | null
  booking: string | null
}
export type Revision = { id: string; num: number; created: string; author: string | null; payload: string; source: string }
export const select = `SELECT e.*,r.payload AS published,r.num,r.created AS published_at
  FROM entries e LEFT JOIN revisions r ON r.id=e.published_id WHERE e.kind=?`
const parse = (s: string | null) => (s === null ? null : JSON.parse(s))
export function detail(row: Row) {
  const draft: ContentPayload = JSON.parse(row.draft)
  const payload = parse(row.published)
  return {
    id: row.id,
    kind: row.kind,
    singleton: singleton(row.kind),
    key: singleton(row.kind) ? row.kind : null,
    slug: row.slug,
    slugEditable: !singleton(row.kind) && !row.first_published,
    title: title(draft),
    draft,
    draftVersion: row.version,
    review: parse(row.review),
    published: payload && { payload, revisionId: row.published_id, revisionNo: row.num, publishedAt: row.published_at },
    hasUnpublishedChanges: !payload || !equal(draft, payload),
    archivedAt: row.archived,
    firstPublishedAt: row.first_published,
    createdAt: row.created,
    updatedAt: row.updated,
    lastEditedAt: row.updated,
    lastEditedBy: parse(row.author),
    booking: parse(row.booking),
  }
}
// JSONB 及瀏覽器欄位順序可能不同。
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && equal(v, (b as Record<string, unknown>)[k]))
  )
}

export function listItem(row: Row) {
  const { draft, published, review, ...base } = detail(row)
  return {
    ...base,
    published: !!published,
    publishedRevisionNo: row.num,
    reviewPending: !!review,
    category: 'category' in draft ? draft.category : null,
    date: 'date' in draft ? draft.date : null,
    sortOrder: 'sortOrder' in draft ? draft.sortOrder : null,
    publishedSortOrder: published?.payload.sortOrder ?? null,
  }
}
export async function validRefs(db: D1Database, payload: ContentPayload, publishing = false) {
  const media = [...new Set(collectMediaRefs(payload).map((r) => r.mediaId))]
  if (media.length) {
    const count = await db
      .prepare(
        `SELECT count(*) FROM media WHERE id IN (SELECT value FROM json_each(?))
      AND json_extract(detail,'$.status')='READY' AND json_extract(detail,'$.trashedAt') IS NULL`,
      )
      .bind(JSON.stringify(media))
      .first<number>('count(*)')
    if (count !== media.length) return false
  }
  const refs = collectEntryRefs(payload)
  if (!refs.length) return true
  const rows = (
    await db
      .prepare('SELECT id,kind FROM entries WHERE archived IS NULL AND (?=0 OR published_id IS NOT NULL)')
      .bind(Number(publishing))
      .all<Row>()
  ).results
  return refs.every((ref) => rows.some((r) => r.id === ref.targetEntryId && r.kind === ref.targetKind))
}
