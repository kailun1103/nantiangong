import type { HeaderThemeSetting } from '../headerTheme'
import type { PublicImage } from './image'

/*
 * 官網元件使用的資料形狀（由公開 API 的已發布 DTO 轉換而來，見 mappers.ts）。
 * 元件只依賴這裡的型別；API 欄位調整時只需修改轉換函式。
 * 未經宮方確認的欄位為 null 或空陣列，畫面顯示既有的洽詢提示。
 */

/** 長文 JSON（Tiptap doc）；由 lib/rich-text 驗證後輸出 */
export type RichTextDoc = unknown

/** 官網顯示的社群帳號（Instagram、Facebook） */
export interface SocialAccount {
  /** 帳號說明，例如「南天宮」；未填時為 null */
  label: string | null
  /** 帳號 https 網址 */
  url: string
  /** 顯示用帳號名稱，例如「@nantiangong」；網址看不出帳號時為網址本身（不含 https://） */
  handle: string
}

/**
 * 官網共用的宮廟與聯絡資訊（已發布的宮廟資料與網站設定）。
 * 由 hooks/useSiteInfo.ts 提供給各元件；預約流程（booking-ui）也使用，欄位只增不改。
 */
export interface SiteInfo {
  /** 完整宮名，例如「南天宮道士壇・禾光道室」 */
  templeName: string
  /** 簡稱，例如「南天宮」 */
  shortName: string
  /** 宮名的其餘部分，例如「道士壇・禾光道室」；沒有時為空字串 */
  subName: string
  /** 顯示用電話，例如「0965-393-245」 */
  phoneDisplay: string
  /** 撥號連結，例如「tel:+886965393245」 */
  phoneHref: string
  /** 官方 LINE（https 網址） */
  lineUrl: string
  /** Instagram 帳號，依顯示順序；未設定時為空陣列 */
  instagramAccounts: SocialAccount[]
  /** Facebook 帳號，依顯示順序；未設定時為空陣列 */
  facebookAccounts: SocialAccount[]
  /** 完整地址（含樓層），例如「台北市文山區景福街162號2樓」 */
  address: string
  /** 地址第一行（縣市區），例如「台北市文山區」 */
  addressLine1: string
  /** 地址第二行（路街門牌），例如「景福街162號」 */
  addressLine2: string
  /** 樓層，例如「2樓」；沒有時為 null */
  floor: string | null
  /** 地圖查詢文字 */
  mapQuery: string
  /** 嵌入地圖網址（由地圖查詢文字計算，不保存任意 iframe HTML） */
  mapsEmbedUrl: string
  /** Google 地圖路線網址 */
  mapsDirectionsUrl: string
  /** 捷運交通說明；未確認時為 null */
  mrt: string | null
  /** 停車說明；未確認時為 null */
  parking: string | null
  /** 開放時間；未確認時為 null */
  openingHours: string | null
}

export interface MainDeitySummary {
  name: string
  /** 奉祀尊數；未確認時為 null */
  statueCount: number | null
  /** 祖廟；未確認時為 null */
  ancestralTemple: string | null
}

/** 宮廟的共用事實（Header、Footer、首頁、關於頁、JSON-LD 共用） */
export interface TempleSummary {
  /** 宗旨，例如 ['仁','義','禮','智','信'] */
  principles: string[]
  /** 宗派，例如「台北正一道派」 */
  lineage: string | null
  mainDeity: MainDeitySummary | null
}

/** 網站預設 SEO（各頁可覆寫） */
export interface SeoDefaults {
  /** 網站完整標題（首頁 title） */
  siteTitle: string
  /** 預設 description */
  description: string
  /** 預設分享圖；未設定時為 null */
  ogImage: PublicImage | null
}

/** root loader 提供給全站的已發布資料 */
export interface PublicSite {
  info: SiteInfo
  temple: TempleSummary
  seo: SeoDefaults
  /** 頂端列配色（底色；字與按鈕顏色由 lib/headerTheme 依底色搭配） */
  headerTheme: HeaderThemeSetting
}

/** 服務項目頁最上方的橫幅；沒有照片時頁面維持一般標題 */
export interface ServicesBanner {
  image: PublicImage | null
  /** 說明文字，可含換行；沒有時顯示預設說明 */
  text: string | null
}

/** 單頁 SEO 覆寫；未填的欄位由頁面內容衍生 */
export interface SeoOverride {
  title: string | null
  description: string | null
  ogImage: PublicImage | null
}

export interface ServiceSummary {
  slug: string
  name: string
  /** 代表字 */
  mark: string
  tagline: string
  /** 僅於特定日期（天赦日等）辦理 */
  specialDateOnly: boolean
  image: PublicImage | null
}

/** 服務頁的節日（例如麒麟日、鳳凰日）與它一年的辦理日期 */
export interface ServiceScheduleGroup {
  name: string
  /** 對象，例如「主旺男」 */
  audience: string | null
  /** 祈求項目，例如「補文昌工作運」 */
  summary: string | null
  description: string | null
  /** YYYY-MM-DD（台北曆日），由早到晚 */
  dates: string[]
}

export interface ServiceSchedule {
  /** 日期表標題，例如「丁未年 十個吉日」 */
  title: string | null
  note: string | null
  groups: ServiceScheduleGroup[]
  /** 全年報名說明；沒有時不顯示全年報名 */
  annualSignup: string | null
}

/** 服務頁一格一項的辦理項目，例如「造庫法事」 */
export interface ServiceOffering {
  name: string
  description: string | null
  /** 辦理日期（文字） */
  when: string | null
  fee: string | null
  image: PublicImage | null
}

export interface ServiceOfferings {
  title: string | null
  /** TOP 在服務資訊之前、BOTTOM 在服務資訊之後 */
  placement: 'TOP' | 'BOTTOM'
  items: ServiceOffering[]
}

export interface ServiceDetail extends ServiceSummary {
  intro: RichTextDoc | null
  /** 節日與日期表；多數服務沒有 */
  schedule: ServiceSchedule | null
  /** 一格一項的辦理項目；多數服務沒有 */
  offerings: ServiceOfferings | null
  suitableFor: string[]
  preparation: string[]
  duration: string | null
  fee: string | null
  /** 是否開放線上預約 */
  bookingEnabled: boolean
  seo: SeoOverride
}

export interface EventSummary {
  slug: string
  title: string
  /** YYYY-MM-DD（台北曆日） */
  date: string
  /** HH:mm；未填按整日顯示 */
  startTime: string | null
  endTime: string | null
  location: string
  summary: string
  cover: PublicImage | null
  /** 即將舉行或已結束（由 API 依台北現在時間判斷） */
  upcoming: boolean
  /** 示範內容（只在本機示範 seed 出現），畫面標示「示範」 */
  isDemo: boolean
}

export interface EventDetail extends EventSummary {
  description: RichTextDoc | null
  /** 報名說明文字；沒有時為 null */
  registration: string | null
  /** 報名連結（站內路徑、tel: 或 https） */
  registrationLink: HomeCta | null
  seo: SeoOverride
}

export type DeityCategory = 'MAIN' | 'COMPANION' | 'GUARDIAN'

export interface DeityView {
  slug: string
  name: string
  category: DeityCategory
  /** 經宮方確認並發布的介紹 */
  description: RichTextDoc | null
  image: PublicImage | null
  statueCount: number | null
  ancestralTemple: string | null
}

export interface PriestView {
  slug: string
  name: string
  daoName: string | null
  lineage: string | null
  bio: RichTextDoc | null
  image: PublicImage | null
}

/** 首頁的固定區塊類型 */
export type HomeSectionType = 'hero' | 'intro' | 'services' | 'events' | 'priest' | 'contact'

export interface HomeCta {
  label: string
  /** 站內路徑、tel: 或 https 網址（後端已驗證，前台再檢查一次） */
  href: string
}

export interface HomeView {
  heroImage: PublicImage | null
  /** 主標語；可含換行 */
  tagline: string | null
  /** 主視覺下方的簡短說明 */
  lead: string | null
  /** 本宮簡介 */
  intro: RichTextDoc | null
  primaryCta: HomeCta | null
  interiorImage: PublicImage | null
  /** 顯示中的區塊，依設定順序 */
  sections: HomeSectionType[]
  /** 精選服務；未設定時顯示全部已發布服務 */
  featuredServices: ServiceSummary[]
  /** 精選道長 */
  featuredPriests: PriestView[]
  seo: SeoOverride
}

export interface TempleDetail extends TempleSummary {
  /** 本宮沿革 */
  history: RichTextDoc | null
  image: PublicImage | null
  seo: SeoOverride
}

/** 首頁 loader 的資料（首頁與首頁草稿預覽共用） */
export interface HomePageData {
  home: HomeView
  /** 首頁要列出的服務（精選或全部已發布服務） */
  services: ServiceSummary[]
  /** 近期法會（API 依台北現在時間判斷為即將舉行者），最多三場 */
  upcomingEvents: EventSummary[]
  /** 精選道長；沒有已發布道長時為 null，不顯示該區塊 */
  priest: PriestView | null
}

/** 關於頁 loader 的資料（關於頁與宮廟／神明／道長草稿預覽共用） */
export interface AboutPageData {
  temple: TempleDetail
  /** 已發布的神明（主祀、陪祀、護法），依後台設定的順序 */
  deities: DeityView[]
  priests: PriestView[]
  /** 關於頁的一句說明（由宮廟資料衍生） */
  description: string
}
