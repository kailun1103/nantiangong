import { apiClient } from '../../../lib/api/client'
import type { EditorValue, PayloadByApiKind } from '../../../components/admin/content/model/payloads'
import type { ApiContentKind } from '../../../pages/admin/content/kinds'
import type { DraftSaveRequest } from './draftSaveQueue'
import { parseEntry, parseListItem, parseRevision, parseRevisionDetail, type ContentListItem } from './parse'
import { parsePayload } from './parsePayload'
import { contentCall, contentCallEmpty } from './request'

/*
 * 內容 API 的請求函式（不含快取處理；快取由 hooks 處理）。
 * kind 一律用 API 種類（EVENT、SITE_SETTINGS…）；單筆內容的 id 可用 'singleton'。
 */

const BASE = '/api/v1/admin/content/{kind}/{id}'

function path<K extends ApiContentKind>(kind: K, id: string) {
  return { params: { path: { kind, id } } }
}

/* ---------- 列表 ---------- */

export interface ContentListQuery {
  q?: string
  status?: 'PUBLISHED' | 'UNPUBLISHED'
  hasUnpublishedChanges?: boolean
  pendingReview?: boolean
  archived?: boolean
  category?: 'MAIN' | 'COMPANION' | 'GUARDIAN'
  dateFrom?: string
  dateTo?: string
  sort?: 'order' | 'updatedAt' | 'title' | 'date'
  order?: 'asc' | 'desc'
  page?: number
  pageSize?: number
}

export interface ContentListPage {
  items: ContentListItem[]
  page: number
  pageSize: number
  total: number
}

export async function fetchContentList(kind: ApiContentKind, query: ContentListQuery, signal?: AbortSignal): Promise<ContentListPage> {
  const body = await contentCall(apiClient.GET('/api/v1/admin/content/{kind}', { params: { path: { kind }, query }, signal }))
  return { items: body.data.map(parseListItem), page: body.meta.page, pageSize: body.meta.pageSize, total: body.meta.total }
}

/** 取得全部（最多 maxPages 頁，每頁 100 筆）；排序對話框與待審清單使用 */
export async function fetchAllContent(kind: ApiContentKind, query: ContentListQuery, signal?: AbortSignal, maxPages = 5): Promise<ContentListItem[]> {
  const items: ContentListItem[] = []
  for (let page = 1; page <= maxPages; page += 1) {
    const result = await fetchContentList(kind, { ...query, page, pageSize: 100 }, signal)
    items.push(...result.items)
    if (page * result.pageSize >= result.total) break
  }
  return items
}

/* ---------- 單筆 ---------- */

export async function fetchContentEntry<K extends ApiContentKind>(kind: K, id: string, signal?: AbortSignal) {
  const body = await contentCall(apiClient.GET(BASE, { ...path(kind, id), signal }))
  return parseEntry(kind, body.data)
}

export async function createContent<K extends ApiContentKind>(kind: K, input: { slug?: string; payload: PayloadByApiKind[K] }) {
  const body = await contentCall(
    apiClient.POST('/api/v1/admin/content/{kind}', { params: { path: { kind } }, body: { slug: input.slug || undefined, payload: input.payload } }),
  )
  return parseEntry(kind, body.data)
}

/** 新增用的初始 payload：其餘欄位補空值 */
export function initialPayload<K extends ApiContentKind>(kind: K, fields: Record<string, unknown>): PayloadByApiKind[K] {
  return parsePayload(kind, { ...fields, kind })
}

export async function duplicateContent<K extends ApiContentKind>(kind: K, id: string) {
  const body = await contentCall(apiClient.POST(`${BASE}/duplicate`, path(kind, id)))
  return parseEntry(kind, body.data)
}

export async function saveContentDraft<K extends ApiContentKind>(
  kind: K,
  id: string,
  request: DraftSaveRequest<EditorValue<PayloadByApiKind[K]>>,
  options: { sendSlug: boolean },
) {
  const body = await contentCall(
    apiClient.PUT(`${BASE}/draft`, {
      ...path(kind, id),
      body: {
        expectedVersion: request.expectedVersion,
        payload: request.payload.payload,
        slug: options.sendSlug && request.payload.slug ? request.payload.slug : undefined,
        checkpoint: request.checkpoint,
      },
    }),
  )
  return parseEntry(kind, body.data)
}

export async function submitContent<K extends ApiContentKind>(kind: K, id: string, expectedVersion: number) {
  const body = await contentCall(apiClient.POST(`${BASE}/submit`, { ...path(kind, id), body: { expectedVersion } }))
  return parseEntry(kind, body.data)
}

export async function publishContent<K extends ApiContentKind>(kind: K, id: string, expectedVersion: number) {
  const body = await contentCall(apiClient.POST(`${BASE}/publish`, { ...path(kind, id), body: { expectedVersion } }))
  return { entry: parseEntry(kind, body.data.entry), unchanged: body.data.status === 'UNCHANGED', message: body.data.message }
}

export async function unpublishContent<K extends ApiContentKind>(
  kind: K,
  id: string,
  input: { expectedVersion: number; reason: string; confirmedActiveAppointments: number | null },
) {
  const body = await contentCall(
    apiClient.POST(`${BASE}/unpublish`, {
      ...path(kind, id),
      body: {
        expectedVersion: input.expectedVersion,
        reason: input.reason,
        confirmedActiveAppointments: input.confirmedActiveAppointments ?? undefined,
      },
    }),
  )
  return parseEntry(kind, body.data)
}

export async function archiveContent<K extends ApiContentKind>(
  kind: K,
  id: string,
  input: { expectedVersion: number; reason: string; confirmedActiveAppointments: number | null },
) {
  const body = await contentCall(
    apiClient.POST(`${BASE}/archive`, {
      ...path(kind, id),
      body: {
        expectedVersion: input.expectedVersion,
        reason: input.reason || undefined,
        confirmedActiveAppointments: input.confirmedActiveAppointments ?? undefined,
      },
    }),
  )
  return parseEntry(kind, body.data)
}

export async function unarchiveContent<K extends ApiContentKind>(kind: K, id: string, expectedVersion: number) {
  const body = await contentCall(apiClient.POST(`${BASE}/unarchive`, { ...path(kind, id), body: { expectedVersion } }))
  return parseEntry(kind, body.data)
}

/**
 * 永久刪除（主管）：只限從未發布過的多筆內容，草稿與所有版本一併移除；成功回 204。
 * 發布過、仍被引用或 SERVICE 已有預約紀錄時回 409（INVALID_TRANSITION／CONTENT_IN_USE），版本不符回 EDIT_CONFLICT。
 */
export async function deleteContent(kind: ApiContentKind, id: string, expectedVersion: number): Promise<void> {
  await contentCallEmpty(apiClient.DELETE(BASE, { params: { path: { kind, id }, query: { expectedVersion } } }))
}

export async function fetchPublishCheck(kind: ApiContentKind, id: string, signal?: AbortSignal) {
  const body = await contentCall(apiClient.GET(`${BASE}/publish-check`, { ...path(kind, id), signal }))
  return body.data
}

export async function fetchImpact(kind: ApiContentKind, id: string, signal?: AbortSignal) {
  const body = await contentCall(apiClient.GET(`${BASE}/impact`, { ...path(kind, id), signal }))
  return body.data
}

/* ---------- 版本 ---------- */

export async function fetchRevisions(kind: ApiContentKind, id: string, page: number, pageSize: number, signal?: AbortSignal) {
  const body = await contentCall(apiClient.GET(`${BASE}/revisions`, { params: { path: { kind, id }, query: { page, pageSize } }, signal }))
  return { items: body.data.map(parseRevision), page: body.meta.page, pageSize: body.meta.pageSize, total: body.meta.total }
}

export async function fetchRevision<K extends ApiContentKind>(kind: K, id: string, revisionId: string, signal?: AbortSignal) {
  const body = await contentCall(
    apiClient.GET(`${BASE}/revisions/{revisionId}`, { params: { path: { kind, id, revisionId } }, signal }),
  )
  return parseRevisionDetail(kind, body.data)
}

export async function restoreRevision<K extends ApiContentKind>(kind: K, id: string, input: { expectedVersion: number; revisionId: string }) {
  const body = await contentCall(apiClient.POST(`${BASE}/restore`, { ...path(kind, id), body: input }))
  return parseEntry(kind, body.data)
}

/* ---------- 發布排序 ---------- */

export async function publishOrder(kind: ApiContentKind, items: Array<{ id: string; expectedVersion: number }>) {
  const body = await contentCall(apiClient.POST('/api/v1/admin/content/{kind}/publish-order', { params: { path: { kind } }, body: { items } }))
  return { publishedCount: body.data.publishedCount, draftOnlyCount: body.data.draftOnlyCount, items: body.data.items.map(parseListItem) }
}
