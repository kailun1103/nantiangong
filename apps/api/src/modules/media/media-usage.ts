import type { ContentKind } from '../../generated/prisma/enums'
import { KIND_LABELS } from '../content/content-kinds'

// 使用位置的內容名稱與後台編輯頁路徑（admin 路由見 apps/web/src/pages/admin/content/routes.ts）

const COLLECTION_PATHS: Readonly<Partial<Record<ContentKind, string>>> = {
  SERVICE: 'services',
  EVENT: 'events',
  DEITY: 'deities',
  PRIEST: 'priests',
}

const SINGLETON_PATHS: Readonly<Partial<Record<ContentKind, string>>> = {
  HOME: '/admin/content/home',
  TEMPLE: '/admin/content/temple',
  SITE_SETTINGS: '/admin/content/site-settings',
}

export function contentKindLabel(kind: ContentKind): string {
  return KIND_LABELS[kind]
}

export function contentEditPath(kind: ContentKind, entryId: string): string {
  const singleton = SINGLETON_PATHS[kind]
  if (singleton !== undefined) return singleton
  const collection = COLLECTION_PATHS[kind]
  return collection === undefined ? '/admin' : `/admin/content/${collection}/${entryId}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 從草稿 payload 取名稱（title／name）；沒有時用 slug，再沒有用內容種類名稱
export function contentEntryTitle(kind: ContentKind, slug: string | null, payload: unknown): string {
  if (isRecord(payload)) {
    for (const field of ['title', 'name', 'displayName']) {
      const value = payload[field]
      if (typeof value === 'string' && value.trim() !== '') return value.trim()
    }
  }
  if (slug !== null && slug !== '') return slug
  return contentKindLabel(kind)
}
