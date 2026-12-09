import { AppError } from '../../common/errors/app-error'
import { ContentKind } from '../../generated/prisma/enums'

// 七種內容；順序即後台顯示順序
export const CONTENT_KINDS = [
  ContentKind.HOME,
  ContentKind.TEMPLE,
  ContentKind.SITE_SETTINGS,
  ContentKind.SERVICE,
  ContentKind.EVENT,
  ContentKind.DEITY,
  ContentKind.PRIEST,
] as const

// 固定單筆內容：不可新增、下架、封存，以 key 識別
export const SINGLETON_KINDS = [ContentKind.HOME, ContentKind.TEMPLE, ContentKind.SITE_SETTINGS] as const
export type SingletonKind = (typeof SINGLETON_KINDS)[number]

// 多筆內容：有 slug、排序，可新增、下架、封存
export const COLLECTION_KINDS = [ContentKind.SERVICE, ContentKind.EVENT, ContentKind.DEITY, ContentKind.PRIEST] as const
export type CollectionKind = (typeof COLLECTION_KINDS)[number]

export const SINGLETON_KEYS: Readonly<Record<SingletonKind, string>> = {
  HOME: 'home',
  TEMPLE: 'temple',
  SITE_SETTINGS: 'site-settings',
}

export const KIND_LABELS: Readonly<Record<ContentKind, string>> = {
  HOME: '首頁',
  TEMPLE: '宮廟資料',
  SITE_SETTINGS: '網站資訊',
  SERVICE: '服務',
  EVENT: '活動',
  DEITY: '神明',
  PRIEST: '道長',
}

// 稽核紀錄的資源種類
export const CONTENT_AUDIT_RESOURCE = 'content_entry'

export function isSingletonKind(kind: ContentKind): kind is SingletonKind {
  return SINGLETON_KINDS.some((value) => value === kind)
}

export function isCollectionKind(kind: ContentKind): kind is CollectionKind {
  return COLLECTION_KINDS.some((value) => value === kind)
}

export function isContentKind(value: unknown): value is ContentKind {
  return typeof value === 'string' && CONTENT_KINDS.some((kind) => kind === value)
}

// 路徑參數：接受 SERVICE、service、site-settings、site_settings 等寫法；不認得的種類回 404
export function parseKindParam(value: string): ContentKind {
  const normalized = value.trim().toUpperCase().replaceAll('-', '_')
  if (!isContentKind(normalized)) throw new AppError('NOT_FOUND', '沒有這種內容')
  return normalized
}
