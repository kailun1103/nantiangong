import type { MediaListQuery } from './api'

/*
 * media 領域的 Query key；第一段固定為 'media'。
 * 上傳、編輯、回收等變更後以 mediaKeys.all 前綴讓列表、詳細與選圖器一起更新。
 */
export const mediaKeys = {
  all: ['media'] as const,
  lists: ['media', 'list'] as const,
  list: (query: MediaListQuery) => ['media', 'list', query] as const,
  detail: (id: string) => ['media', 'detail', id] as const,
  usages: (id: string) => ['media', 'usages', id] as const,
  facets: ['media', 'facets'] as const,
}
