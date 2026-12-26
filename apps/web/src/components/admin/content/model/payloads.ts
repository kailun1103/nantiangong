import type { HeaderThemePreset } from '../../../../lib/headerTheme'
import type { RichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import type { ContentMediaRef } from './media'

/*
 * 各種內容的草稿 payload（與 API 的 *PayloadDto 相同形狀；長文為 allowlist 格式的 RichTextDoc）。
 * 草稿可以不完整：文字可為空字串、圖片可為 null；發布前由後端檢查必填。
 */

export interface ActionLink {
  label: string
  href: string
}

export interface SeoPayload {
  title: string
  description: string
  ogImage: ContentMediaRef | null
}

export const HOME_SECTION_TYPES = ['hero', 'intro', 'services', 'events', 'priest', 'contact'] as const
export type HomeSectionType = (typeof HOME_SECTION_TYPES)[number]

export interface HomeSection {
  type: HomeSectionType
  visible: boolean
}

export interface HomePayload {
  kind: 'HOME'
  heroImage: ContentMediaRef | null
  tagline: string
  lead: string
  intro: RichTextDoc | null
  primaryCta: ActionLink | null
  interiorImage: ContentMediaRef | null
  sections: HomeSection[]
  featuredServiceIds: string[]
  featuredPriestIds: string[]
  seo: SeoPayload
}

export interface TemplePayload {
  kind: 'TEMPLE'
  name: string
  shortName: string
  subName: string
  lineage: string
  principles: string[]
  history: RichTextDoc | null
  image: ContentMediaRef | null
  mainDeityId: string | null
  seo: SeoPayload
}

export interface SiteAddress {
  line1: string
  line2: string
  floor: string
}

export interface BookingWindow {
  startOffsetDays: number
  days: number
}

/** 社群帳號（Instagram、Facebook） */
export interface SocialAccountInput {
  /** 官網顯示在帳號旁的簡短說明，可留空 */
  label: string
  url: string
}

/** 官網頂端列配色的選項（與 lib/headerTheme 的 HeaderThemePreset 相同） */
export const HEADER_THEME_PRESETS = ['PAPER', 'SAND', 'INK', 'VERMILION', 'CUSTOM'] as const satisfies readonly HeaderThemePreset[]

/** 官網頂端列配色（含手機版選單）：四組預設底色，或自訂底色 */
export interface SiteHeaderTheme {
  preset: HeaderThemePreset
  /** 自訂底色 #rrggbb（小寫）；尚未選擇為空字串。改回預設配色時保留，方便再切回自訂 */
  customColor: string
}

/** 服務項目頁最上方的橫幅 */
export interface SiteServicesBanner {
  image: ContentMediaRef | null
  text: string
}

export interface SiteSettingsPayload {
  kind: 'SITE_SETTINGS'
  phoneDisplay: string
  phoneTel: string
  lineUrl: string
  instagramAccounts: SocialAccountInput[]
  facebookAccounts: SocialAccountInput[]
  address: SiteAddress
  mapQuery: string
  mrt: string
  parking: string
  openingHours: string
  seo: { siteTitle: string; description: string; ogImage: ContentMediaRef | null }
  privacyNotice: RichTextDoc | null
  bookingNotice: string
  bookingWindow: BookingWindow
  headerTheme: SiteHeaderTheme
  servicesBanner: SiteServicesBanner
}

/** 服務頁的一個節日（例如麒麟日）與它的辦理日期 */
export interface ServiceScheduleGroupInput {
  name: string
  audience: string
  summary: string
  description: string
  /** YYYY-MM-DD，由早到晚 */
  dates: string[]
}

/** 服務頁的節日說明、日期表與全年報名 */
export interface ServiceScheduleInput {
  title: string
  note: string
  groups: ServiceScheduleGroupInput[]
  annualSignup: string
}

/** 服務頁一格一項的辦理項目；沒有名稱的格子官網不顯示 */
export interface ServiceOfferingInput {
  name: string
  description: string
  /** 辦理日期（文字） */
  when: string
  fee: string
  image: ContentMediaRef | null
}

export interface ServiceOfferingsInput {
  title: string
  /** TOP 在服務資訊（適用情況、費用等）之前、BOTTOM 在之後 */
  placement: 'TOP' | 'BOTTOM'
  items: ServiceOfferingInput[]
}

export interface ServicePayload {
  kind: 'SERVICE'
  name: string
  mark: string
  tagline: string
  intro: RichTextDoc | null
  /** 沒有節日與日期表時為 null */
  schedule: ServiceScheduleInput | null
  /** 沒有項目格子時為 null */
  offerings: ServiceOfferingsInput | null
  suitableFor: string[]
  preparation: string[]
  duration: string
  fee: string
  image: ContentMediaRef | null
  sortOrder: number
  seo: SeoPayload
}

export interface EventPayload {
  kind: 'EVENT'
  title: string
  date: string | null
  startTime: string | null
  endTime: string | null
  location: string
  summary: string
  description: RichTextDoc | null
  registration: string
  registrationLink: ActionLink | null
  cover: ContentMediaRef | null
  isDemo: boolean
  sortOrder: number
  seo: SeoPayload
}

export const DEITY_CATEGORIES = ['MAIN', 'COMPANION', 'GUARDIAN'] as const
export type DeityCategory = (typeof DEITY_CATEGORIES)[number]

export const DEITY_CATEGORY_LABELS: Record<DeityCategory, string> = {
  MAIN: '主祀',
  COMPANION: '陪祀',
  GUARDIAN: '護法',
}

export interface DeityPayload {
  kind: 'DEITY'
  name: string
  category: DeityCategory
  description: RichTextDoc | null
  image: ContentMediaRef | null
  statueCount: number | null
  ancestralTemple: string
  sortOrder: number
}

export interface PriestPayload {
  kind: 'PRIEST'
  name: string
  daoName: string
  lineage: string
  bio: RichTextDoc | null
  image: ContentMediaRef | null
  sortOrder: number
}

export type ContentPayload = HomePayload | TemplePayload | SiteSettingsPayload | ServicePayload | EventPayload | DeityPayload | PriestPayload

export interface PayloadByApiKind {
  HOME: HomePayload
  TEMPLE: TemplePayload
  SITE_SETTINGS: SiteSettingsPayload
  SERVICE: ServicePayload
  EVENT: EventPayload
  DEITY: DeityPayload
  PRIEST: PriestPayload
}

/** 編輯頁的表單值：payload 加上網址代稱（slug 與 payload 分開儲存，只在從未發布前可改） */
export interface EditorValue<P> {
  slug: string
  payload: P
}
