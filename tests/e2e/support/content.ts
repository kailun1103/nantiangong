import type { APIRequestContext } from '@playwright/test'
import { callEndpoint, expectOk, readPath, resolveEndpoint, type HttpMethod, type ResolvedEndpoint } from './api.ts'
import type { E2EDatabase } from './db.ts'

/*
 * 內容（content_entries／content_revisions）的測試資料與狀態讀取。
 * - 前置資料（例：已發布的活動）經後台 API 建立，端點由 contracts 查出（support/api.ts）；
 *   被測的操作本身（編輯、送審、發布）在各 spec 內走畫面。
 * - 狀態一律以 DB 為準（draft_version、草稿、公開版本），不依賴 API 回應形狀。
 * - EVENT payload 依 apps/api/src/modules/content/dto/payloads.dto.ts（EventPayloadDto）；
 *   欄位異動時只需調整本檔的 eventPayload()。
 */

export type ContentApiKind = 'HOME' | 'TEMPLE' | 'SITE_SETTINGS' | 'SERVICE' | 'EVENT' | 'DEITY' | 'PRIEST'

const BASE = '/api/v1/admin/content'

type Candidate = readonly [HttpMethod, string]

function at(suffix: string, methods: readonly HttpMethod[] = ['POST']): Candidate[] {
  return methods.map((method) => [method, `${BASE}/{kind}/{id}${suffix}`] as const)
}

/** 後台內容端點（依 contracts 查出；可接受的寫法依序嘗試） */
export const contentEndpoints = {
  create: (kind: ContentApiKind): ResolvedEndpoint => resolveEndpoint([['POST', `${BASE}/{kind}`]], kind),
  saveDraft: (kind: ContentApiKind, id: string): ResolvedEndpoint =>
    resolveEndpoint([...at('/draft', ['PUT', 'PATCH']), ...at('', ['PUT', 'PATCH'])], kind, id),
  submitReview: (kind: ContentApiKind, id: string): ResolvedEndpoint =>
    resolveEndpoint([...at('/submit-review'), ...at('/submit'), ...at('/review-request'), ...at('/review')], kind, id),
  publish: (kind: ContentApiKind, id: string): ResolvedEndpoint => resolveEndpoint(at('/publish'), kind, id),
  unpublish: (kind: ContentApiKind, id: string): ResolvedEndpoint => resolveEndpoint(at('/unpublish'), kind, id),
  archive: (kind: ContentApiKind, id: string): ResolvedEndpoint => resolveEndpoint(at('/archive'), kind, id),
}

// ── DB 狀態 ───────────────────────────────────────────────

export interface ContentEntryState {
  id: string
  kind: ContentApiKind
  slug: string | null
  draftVersion: number
  draftPayload: unknown
  publishedRevisionId: string | null
  publishedPayload: unknown
  reviewRequestedVersion: number | null
  archived: boolean
}

interface EntryRow {
  id: string
  kind: ContentApiKind
  slug: string | null
  draft_version: number
  draft_payload: unknown
  published_revision_id: string | null
  published_payload: unknown
  review_requested_version: number | null
  archived: boolean
}

const ENTRY_SELECT = `
  select e.id, e.kind::text as kind, e.slug, e.draft_version, e.draft_payload,
         e.published_revision_id, r.payload as published_payload,
         e.review_requested_version, e.archived_at is not null as archived
  from content_entries e
  left join content_revisions r on r.id = e.published_revision_id`

function toState(row: EntryRow): ContentEntryState {
  return {
    id: row.id,
    kind: row.kind,
    slug: row.slug,
    draftVersion: row.draft_version,
    draftPayload: row.draft_payload,
    publishedRevisionId: row.published_revision_id,
    publishedPayload: row.published_payload,
    reviewRequestedVersion: row.review_requested_version,
    archived: row.archived,
  }
}

export async function readEntry(db: E2EDatabase, id: string): Promise<ContentEntryState> {
  return toState(await db.one<EntryRow>(`${ENTRY_SELECT} where e.id = $1`, [id]))
}

export async function findEntryBySlug(db: E2EDatabase, kind: ContentApiKind, slug: string): Promise<ContentEntryState | undefined> {
  const row = await db.maybeOne<EntryRow>(`${ENTRY_SELECT} where e.kind = $1::content_kind and e.slug = $2`, [kind, slug])
  return row && toState(row)
}

/** 單筆內容（HOME、TEMPLE、SITE_SETTINGS） */
export async function singletonEntry(db: E2EDatabase, kind: 'HOME' | 'TEMPLE' | 'SITE_SETTINGS'): Promise<ContentEntryState> {
  return toState(await db.one<EntryRow>(`${ENTRY_SELECT} where e.kind = $1::content_kind`, [kind]))
}

/** 內容的 audit 紀錄筆數（action 以 like 比對，例：'%publish%'） */
export function countContentAudit(db: E2EDatabase, entryId: string, actionLike: string, actorId?: string): Promise<number> {
  return db.count(
    `select count(*)::int as count from audit_logs
     where resource_id = $1 and action ilike $2 and ($3::uuid is null or actor_id = $3::uuid)`,
    [entryId, actionLike, actorId ?? null],
  )
}

// ── 經 API 的前置操作（request 需已登入） ─────────────────────

export async function createEntry(
  request: APIRequestContext,
  db: E2EDatabase,
  kind: ContentApiKind,
  input: { slug: string; payload: Record<string, unknown> },
): Promise<ContentEntryState> {
  const response = await callEndpoint(request, contentEndpoints.create(kind), { slug: input.slug, payload: input.payload })
  const body = await expectOk(response, `建立 ${kind} 內容`)
  const id = readPath(body, 'data.id')
  if (typeof id === 'string') return readEntry(db, id)
  const found = await findEntryBySlug(db, kind, input.slug)
  if (!found) throw new Error(`建立 ${kind} 後找不到 slug ${input.slug}：${JSON.stringify(body)}`)
  return found
}

/** 以目前 draft_version 儲存草稿（整份 payload） */
export async function saveDraft(
  request: APIRequestContext,
  db: E2EDatabase,
  entry: Pick<ContentEntryState, 'id' | 'kind'>,
  payload: unknown,
): Promise<ContentEntryState> {
  const { draftVersion } = await readEntry(db, entry.id)
  const response = await callEndpoint(request, contentEndpoints.saveDraft(entry.kind, entry.id), { expectedVersion: draftVersion, payload })
  await expectOk(response, `儲存 ${entry.kind} 草稿`)
  return readEntry(db, entry.id)
}

/** 主管發布目前草稿 */
export async function publishEntry(
  request: APIRequestContext,
  db: E2EDatabase,
  entry: Pick<ContentEntryState, 'id' | 'kind'>,
): Promise<ContentEntryState> {
  const { draftVersion } = await readEntry(db, entry.id)
  const response = await callEndpoint(request, contentEndpoints.publish(entry.kind, entry.id), { expectedVersion: draftVersion })
  await expectOk(response, `發布 ${entry.kind}`)
  const state = await readEntry(db, entry.id)
  if (state.publishedRevisionId === null) throw new Error(`發布 ${entry.kind} ${entry.id} 後仍沒有公開版本`)
  return state
}

/**
 * 把單筆設定還原成測試前的公開內容：草稿寫回原 payload 再發布。
 * 用在會改動全站設定的測試（finally 內呼叫），避免影響其他測試。
 */
export async function restorePublishedPayload(
  request: APIRequestContext,
  db: E2EDatabase,
  entry: Pick<ContentEntryState, 'id' | 'kind'>,
  payload: unknown,
): Promise<void> {
  await saveDraft(request, db, entry, payload)
  await publishEntry(request, db, entry)
}

// ── 活動 ──────────────────────────────────────────────────

export interface MediaRefInput {
  mediaId: string
  alt: string
  focalX?: number
  focalY?: number
}

export interface EventInput {
  title: string
  slug: string
  /** 台北曆日 YYYY-MM-DD */
  date: string
  location?: string
  summary?: string
  cover?: MediaRefInput | null
}

function paragraphDoc(text: string): Record<string, unknown> {
  return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }
}

/**
 * EVENT 初始草稿 payload：建立時可只給部分欄位，其餘由後端補預設值。
 * 發布檢查要求標題、日期、地點、摘要與活動說明（content-publish-check.ts）。
 */
export function eventPayload(input: EventInput): Record<string, unknown> {
  const summary = input.summary ?? 'E2E 測試活動摘要'
  return {
    kind: 'EVENT',
    title: input.title,
    date: input.date,
    startTime: null,
    endTime: null,
    location: input.location ?? '南天宮正殿',
    summary,
    description: paragraphDoc(summary),
    registration: '',
    cover: input.cover ? { focalX: 0.5, focalY: 0.5, ...input.cover } : null,
  }
}

/** 建立活動草稿（未發布） */
export function createEventDraft(request: APIRequestContext, db: E2EDatabase, input: EventInput): Promise<ContentEntryState> {
  return createEntry(request, db, 'EVENT', { slug: input.slug, payload: eventPayload(input) })
}

/** 建立並發布活動（request 需為主管） */
export async function createPublishedEvent(
  request: APIRequestContext,
  db: E2EDatabase,
  input: EventInput,
): Promise<ContentEntryState> {
  const entry = await createEventDraft(request, db, input)
  return publishEntry(request, db, entry)
}
