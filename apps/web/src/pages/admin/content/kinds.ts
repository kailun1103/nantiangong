/* 有列表、新增、編輯與版本頁的內容種類；網址 /admin/content/<kind> */
export const CONTENT_KINDS = ['events', 'services', 'deities', 'priests'] as const
export type ContentKind = (typeof CONTENT_KINDS)[number]

/* 單筆內容（固定一筆，直接進編輯頁，不能新增、下架或封存）；網址 /admin/content/<kind> */
export const SINGLETON_KINDS = ['home', 'temple', 'site-settings'] as const
export type SingletonKind = (typeof SINGLETON_KINDS)[number]

export type AnyContentKind = ContentKind | SingletonKind

export const CONTENT_KIND_LABELS: Record<AnyContentKind, string> = {
  events: '法會活動',
  services: '服務介紹',
  deities: '神明與護法',
  priests: '道長',
  home: '首頁',
  temple: '宮廟沿革',
  'site-settings': '網站資訊與 SEO',
}

/** 單筆項目的名稱（「新增活動」「這個服務」） */
export const CONTENT_ITEM_LABELS: Record<AnyContentKind, string> = {
  events: '活動',
  services: '服務',
  deities: '神明',
  priests: '道長',
  home: '首頁',
  temple: '宮廟資料',
  'site-settings': '網站設定',
}

/** 資料庫／API 的內容種類 */
export type ApiContentKind = 'HOME' | 'TEMPLE' | 'SITE_SETTINGS' | 'SERVICE' | 'EVENT' | 'DEITY' | 'PRIEST'

export const API_KIND_OF: Record<AnyContentKind, ApiContentKind> = {
  events: 'EVENT',
  services: 'SERVICE',
  deities: 'DEITY',
  priests: 'PRIEST',
  home: 'HOME',
  temple: 'TEMPLE',
  'site-settings': 'SITE_SETTINGS',
}

export function kindFromApi(apiKind: ApiContentKind): AnyContentKind {
  const entry = Object.entries(API_KIND_OF).find(([, value]) => value === apiKind)
  if (!entry || !isAnyContentKind(entry[0])) throw new Error(`未知的內容種類：${apiKind}`)
  return entry[0]
}

export function isContentKind(value: string | undefined): value is ContentKind {
  return CONTENT_KINDS.some((kind) => kind === value)
}

export function isSingletonKind(value: string | undefined): value is SingletonKind {
  return SINGLETON_KINDS.some((kind) => kind === value)
}

export function isAnyContentKind(value: string | undefined): value is AnyContentKind {
  return isContentKind(value) || isSingletonKind(value)
}

/** 從 /admin/content/<kind>/... 取出內容種類（多筆） */
export function contentKindFromPath(pathname: string): ContentKind | undefined {
  const segment = pathname.split('/')[3]
  return isContentKind(segment) ? segment : undefined
}

/** 從 /admin/content/<kind>/... 取出任一內容種類 */
export function anyContentKindFromPath(pathname: string): AnyContentKind | undefined {
  const segment = pathname.split('/')[3]
  return isAnyContentKind(segment) ? segment : undefined
}

/* ---------- 網址 ---------- */

export function listPath(kind: ContentKind): string {
  return `/admin/content/${kind}`
}

/** 編輯頁；單筆內容固定在 /admin/content/<kind> */
export function editPath(kind: AnyContentKind, id: string): string {
  return isSingletonKind(kind) ? `/admin/content/${kind}` : `/admin/content/${kind}/${encodeURIComponent(id)}`
}

export function revisionsPath(kind: AnyContentKind, id: string): string {
  return isSingletonKind(kind) ? `/admin/content/${kind}/revisions` : `/admin/content/${kind}/${encodeURIComponent(id)}/revisions`
}

/** API 路徑參數（/api/v1/admin/content/:kind）；後端接受大小寫與 - 或 _ */
export function apiKindParam(kind: AnyContentKind): string {
  return API_KIND_OF[kind]
}

/**
 * 草稿預覽（public-site 實作）；revisionId 指定預覽保留版本。
 * kind 用 API 種類的小寫（event、service、deity、priest、home、temple、site-settings），可直接轉給預覽 API。
 */
export function previewPath(kind: AnyContentKind, id: string, revisionId?: string): string {
  const base = `/admin/preview/${API_KIND_OF[kind].toLowerCase().replace('_', '-')}/${encodeURIComponent(id)}`
  return revisionId ? `${base}?revisionId=${encodeURIComponent(revisionId)}` : base
}
