import type { components, operations } from '@nantiangong/contracts'
import { apiClient } from '../../../lib/api/client'
import { unwrap, unwrapEmpty } from '../../../lib/api/result'

/*
 * 後台媒體庫 API（型別來自 @nantiangong/contracts）。
 * 網址查詢字串（使用者可任意修改）在這裡轉成 API 接受的型別，無效值直接忽略。
 */

export type MediaListItem = components['schemas']['MediaListItemDto']
export type MediaDetail = components['schemas']['MediaDetailDto']
export type MediaUsage = components['schemas']['MediaUsageDto']
export type MediaFacets = components['schemas']['MediaFacetsDto']
export type MediaStatus = components['schemas']['MediaStatus']
export type MediaListQuery = NonNullable<operations['adminMediaList']['parameters']['query']>
export type MediaUpdateInput = components['schemas']['UpdateMediaDto']

export interface MediaListPage {
  items: MediaListItem[]
  meta: { page: number; pageSize: number; total: number }
}

const STATUSES: readonly MediaStatus[] = ['PROCESSING', 'READY', 'FAILED']
const SORTS = ['createdAt', 'title', 'bytes'] as const

function isStatus(value: string): value is MediaStatus {
  return STATUSES.some((status) => status === value)
}

function isSort(value: string): value is (typeof SORTS)[number] {
  return SORTS.some((sort) => sort === value)
}

/** 列表網址參數 → API 查詢參數 */
export function toMediaQuery(raw: Record<string, string | number>): MediaListQuery {
  const text = (key: string): string => {
    const value = raw[key]
    return value === undefined ? '' : String(value).trim()
  }
  const query: MediaListQuery = {}
  const page = Number(raw.page)
  const pageSize = Number(raw.pageSize)
  if (Number.isInteger(page) && page >= 1) query.page = page
  if (Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= 100) query.pageSize = pageSize
  if (text('q')) query.q = text('q').slice(0, 100)
  if (text('category')) query.category = text('category').slice(0, 30)
  if (text('tag')) query.tag = text('tag').slice(0, 30)
  const status = text('status')
  if (isStatus(status)) query.status = status
  const usage = text('usage')
  if (usage === 'IN_USE' || usage === 'UNUSED') query.usage = usage
  if (text('trashed') === 'true') query.trashed = 'true'
  const sort = text('sort')
  if (isSort(sort)) query.sort = sort
  const order = text('order')
  if (order === 'asc' || order === 'desc') query.order = order
  return query
}

export async function fetchMediaList(query: MediaListQuery, signal?: AbortSignal): Promise<MediaListPage> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/media', { params: { query }, signal }))
  return { items: body.data, meta: body.meta }
}

export async function fetchMedia(id: string, signal?: AbortSignal): Promise<MediaDetail> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/media/{id}', { params: { path: { id } }, signal }))
  return body.data
}

export async function fetchMediaUsages(id: string, signal?: AbortSignal): Promise<MediaUsage[]> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/media/{id}/usages', { params: { path: { id } }, signal }))
  return body.data
}

export async function fetchMediaFacets(signal?: AbortSignal): Promise<MediaFacets> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/media/facets', { signal }))
  return body.data
}

export async function updateMedia(id: string, input: MediaUpdateInput): Promise<MediaDetail> {
  const body = await unwrap(apiClient.PATCH('/api/v1/admin/media/{id}', { params: { path: { id } }, body: input }))
  return body.data
}

export async function retryMedia(id: string): Promise<MediaDetail> {
  const body = await unwrap(apiClient.POST('/api/v1/admin/media/{id}/retry', { params: { path: { id } } }))
  return body.data
}

export async function trashMedia(id: string): Promise<MediaDetail> {
  const body = await unwrap(apiClient.POST('/api/v1/admin/media/{id}/trash', { params: { path: { id } } }))
  return body.data
}

export async function restoreMedia(id: string): Promise<MediaDetail> {
  const body = await unwrap(apiClient.POST('/api/v1/admin/media/{id}/restore', { params: { path: { id } } }))
  return body.data
}

export async function purgeMedia(id: string): Promise<void> {
  await unwrapEmpty(apiClient.DELETE('/api/v1/admin/media/{id}', { params: { path: { id } } }))
}

/** 原檔下載網址（需登入；瀏覽器以連結下載，不在頁面上載入原圖） */
export function mediaOriginalUrl(id: string): string {
  return `/api/v1/admin/media/${encodeURIComponent(id)}/original`
}

/** 衍生圖網址；後台縮圖用 w400、預覽用 w960 */
export function mediaVariantUrl(id: string, variant: 'w400' | 'w960' | 'w1600' | 'w2400'): string {
  return `/media/${encodeURIComponent(id)}/${variant}`
}
