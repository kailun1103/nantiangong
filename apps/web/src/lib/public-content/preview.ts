import type { AboutPageData, EventDetail, HomePageData, PublicSite, RichTextDoc, ServiceDetail, ServicesBanner, ServiceSummary } from './types'

/*
 * 後台草稿預覽：網址 /admin/preview/{kind}/{id}?revisionId=
 * kind 使用 API 種類的小寫（event、service、deity、priest、home、temple、site-settings），
 * 原樣轉給 GET /api/v1/admin/content/:kind/:id/preview。
 */

export const PREVIEW_KINDS = ['HOME', 'TEMPLE', 'SITE_SETTINGS', 'SERVICE', 'EVENT', 'DEITY', 'PRIEST'] as const
export type PreviewKind = (typeof PREVIEW_KINDS)[number]

export const PREVIEW_KIND_LABELS: Record<PreviewKind, string> = {
  HOME: '首頁',
  TEMPLE: '宮廟資料',
  SITE_SETTINGS: '網站資訊',
  SERVICE: '服務',
  EVENT: '法會活動',
  DEITY: '神明',
  PRIEST: '道長',
}

/** 網址的 kind（event、site-settings、SITE_SETTINGS 等寫法）轉成 API 種類；不認得回 null */
export function parsePreviewKind(value: string | undefined): PreviewKind | null {
  if (!value) return null
  const normalized = value.trim().toUpperCase().replaceAll('-', '_')
  return PREVIEW_KINDS.find((kind) => kind === normalized) ?? null
}

/** 網址上的 kind 寫法（小寫、連字號） */
export function previewKindParam(kind: PreviewKind): string {
  return kind.toLowerCase().replaceAll('_', '-')
}

/** 預覽頁「回到編輯」的後台路徑（對應 content-ui 的路由） */
export function editPathOf(kind: PreviewKind, id: string): string {
  switch (kind) {
    case 'HOME':
      return '/admin/content/home'
    case 'TEMPLE':
      return '/admin/content/temple'
    case 'SITE_SETTINGS':
      return '/admin/content/site-settings'
    case 'SERVICE':
      return `/admin/content/services/${encodeURIComponent(id)}`
    case 'EVENT':
      return `/admin/content/events/${encodeURIComponent(id)}`
    case 'DEITY':
      return `/admin/content/deities/${encodeURIComponent(id)}`
    case 'PRIEST':
      return `/admin/content/priests/${encodeURIComponent(id)}`
  }
}

interface PreviewBase {
  /** 預覽使用的全站資料（網站設定、宮廟資料預覽時為草稿組成的版本） */
  site: PublicSite
  /** 預覽標題（例如服務名稱） */
  title: string
}

export type PreviewData = PreviewBase &
  (
    | { kind: 'SERVICE'; service: ServiceDetail; others: ServiceSummary[] }
    | { kind: 'EVENT'; event: EventDetail }
    | { kind: 'HOME'; home: HomePageData }
    | { kind: 'TEMPLE' | 'DEITY' | 'PRIEST'; about: AboutPageData }
    | { kind: 'SITE_SETTINGS'; privacy: RichTextDoc | null; servicesBanner: ServicesBanner }
  )
