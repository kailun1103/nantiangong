import type { ApiSchemas } from '@nantiangong/contracts'
import { facebookName } from '../facebook'
import { DEFAULT_HEADER_THEME } from '../headerTheme'
import { instagramHandle } from '../instagram'
import type { PublicImage } from './image'
import type {
  DeityView,
  EventDetail,
  EventSummary,
  HomeCta,
  HomeView,
  PriestView,
  PublicSite,
  SeoOverride,
  ServiceDetail,
  ServicesBanner,
  ServiceSummary,
  SiteInfo,
  TempleDetail,
  TempleSummary,
} from './types'

/*
 * 公開 API DTO → 官網元件使用的資料形狀。
 * 只挑出畫面需要的欄位（例如 booking.serviceId 不進入官網頁面資料），
 * 並把可選欄位的空字串統一成 null，畫面依 null 顯示洽詢提示。
 */

type ImageDto = ApiSchemas['PublicImageDto']
type SeoDto = ApiSchemas['PublicSeoDto']
type ActionLinkDto = ApiSchemas['PublicActionLinkDto']
type SiteDto = ApiSchemas['PublicSiteDto']
type ServiceSummaryDto = ApiSchemas['PublicServiceSummaryDto']
type ServiceDetailDto = ApiSchemas['PublicServiceDetailDto']
type EventSummaryDto = ApiSchemas['PublicEventSummaryDto']
type EventDetailDto = ApiSchemas['PublicEventDetailDto']
type DeityDto = ApiSchemas['PublicDeityDto']
type PriestDto = ApiSchemas['PublicPriestDto']

function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function toImage(dto: ImageDto | null | undefined): PublicImage | null {
  if (!dto) return null
  const image: PublicImage = {
    mediaId: dto.mediaId,
    alt: dto.alt,
    focalX: dto.focalX,
    focalY: dto.focalY,
    zoom: dto.zoom,
    width: dto.width,
    height: dto.height,
    src: dto.src,
    srcSet: dto.srcSet.map((source) => ({ url: source.url, width: source.width })),
  }
  // 只有首頁主視覺有 4:3 高解析橫幅；沒有時不加這個欄位（其他圖片的資料形狀不變）
  if (dto.wideSrcSet && dto.wideSrcSet.length > 0) image.wideSrcSet = dto.wideSrcSet.map((source) => ({ url: source.url, width: source.width }))
  if (dto.wideAvifSrcSet && dto.wideAvifSrcSet.length > 0) image.wideAvifSrcSet = dto.wideAvifSrcSet.map((source) => ({ url: source.url, width: source.width }))
  if (dto.placeholder) image.placeholder = dto.placeholder
  return image
}

function toSeo(dto: SeoDto): SeoOverride {
  return { title: text(dto.title), description: text(dto.description), ogImage: toImage(dto.ogImage) }
}

function toAction(dto: ActionLinkDto | null | undefined): HomeCta | null {
  if (!dto || !text(dto.label) || !text(dto.href)) return null
  return { label: dto.label.trim(), href: dto.href.trim() }
}

export function toSiteInfo(dto: SiteDto['info']): SiteInfo {
  return {
    templeName: dto.templeName,
    shortName: dto.shortName,
    subName: dto.subName,
    phoneDisplay: dto.phoneDisplay,
    phoneHref: dto.phoneHref,
    lineUrl: dto.lineUrl,
    // 舊版 API 回應沒有這些欄位時視為沒有帳號
    instagramAccounts: (dto.instagramAccounts ?? [])
      .filter((account) => account.url.trim() !== '')
      .map((account) => ({ label: text(account.label), url: account.url, handle: instagramHandle(account.url) })),
    facebookAccounts: (dto.facebookAccounts ?? [])
      .filter((account) => account.url.trim() !== '')
      .map((account) => ({ label: text(account.label), url: account.url, handle: facebookName(account.url) })),
    address: dto.address,
    addressLine1: dto.addressLine1,
    addressLine2: dto.addressLine2,
    floor: text(dto.floor),
    mapQuery: dto.mapQuery,
    mapsEmbedUrl: dto.mapsEmbedUrl,
    mapsDirectionsUrl: dto.mapsDirectionsUrl,
    mrt: text(dto.mrt),
    parking: text(dto.parking),
    openingHours: text(dto.openingHours),
  }
}

function toTempleSummary(dto: SiteDto['temple']): TempleSummary {
  const main = dto.mainDeity
  return {
    principles: dto.principles.map((p) => p.trim()).filter(Boolean),
    lineage: text(dto.lineage),
    mainDeity: main ? { name: main.name, statueCount: main.statueCount, ancestralTemple: text(main.ancestralTemple) } : null,
  }
}

/** root loader 的全站資料（不含首頁區塊與隱私文字，避免每頁 HTML 夾帶不需要的內容） */
export function toPublicSite(dto: SiteDto): PublicSite {
  return {
    info: toSiteInfo(dto.info),
    temple: toTempleSummary(dto.temple),
    seo: { siteTitle: dto.seo.siteTitle, description: dto.seo.description, ogImage: toImage(dto.seo.ogImage) },
    headerTheme: dto.headerTheme ? { preset: dto.headerTheme.preset, customColor: dto.headerTheme.customColor } : { ...DEFAULT_HEADER_THEME },
  }
}

/** 服務項目頁的橫幅（只有該頁使用，不放進每頁都有的全站資料） */
export function toServicesBanner(dto: SiteDto): ServicesBanner {
  return { image: toImage(dto.servicesBanner?.image), text: text(dto.servicesBanner?.text ?? null) }
}

export function toTempleDetail(dto: SiteDto['temple']): TempleDetail {
  return { ...toTempleSummary(dto), history: dto.history, image: toImage(dto.image), seo: toSeo(dto.seo) }
}

export function toServiceSummary(dto: ServiceSummaryDto): ServiceSummary {
  return {
    slug: dto.slug,
    name: dto.name,
    // 代表字未填時以名稱第一個字代替，版面不留空白方塊
    mark: text(dto.mark) ?? Array.from(dto.name)[0] ?? '',
    tagline: dto.tagline,
    specialDateOnly: dto.booking.specialDateOnly,
    image: toImage(dto.image),
  }
}

export function toServiceDetail(dto: ServiceDetailDto): ServiceDetail {
  return {
    ...toServiceSummary(dto),
    intro: dto.intro,
    schedule: dto.schedule ?? null,
    offerings: dto.offerings ? { ...dto.offerings, items: dto.offerings.items.map((item) => ({ ...item, image: toImage(item.image) })) } : null,
    suitableFor: dto.suitableFor.map((item) => item.trim()).filter(Boolean),
    preparation: dto.preparation.map((item) => item.trim()).filter(Boolean),
    duration: text(dto.duration),
    fee: text(dto.fee),
    bookingEnabled: dto.booking.enabled,
    seo: toSeo(dto.seo),
  }
}

export function toEventSummary(dto: EventSummaryDto): EventSummary {
  return {
    slug: dto.slug,
    title: dto.title,
    date: dto.date,
    startTime: text(dto.startTime),
    endTime: text(dto.endTime),
    location: dto.location,
    summary: dto.summary,
    cover: toImage(dto.cover),
    upcoming: dto.upcoming,
    isDemo: dto.isDemo,
  }
}

export function toEventDetail(dto: EventDetailDto): EventDetail {
  return {
    ...toEventSummary(dto),
    description: dto.description,
    registration: text(dto.registration),
    registrationLink: toAction(dto.registrationLink),
    seo: toSeo(dto.seo),
  }
}

export function toDeity(dto: DeityDto): DeityView {
  return {
    slug: dto.slug,
    name: dto.name,
    category: dto.category,
    description: dto.description,
    image: toImage(dto.image),
    statueCount: dto.statueCount,
    ancestralTemple: text(dto.ancestralTemple),
  }
}

export function toPriest(dto: PriestDto): PriestView {
  return {
    slug: dto.slug,
    name: dto.name,
    daoName: text(dto.daoName),
    lineage: text(dto.lineage),
    bio: dto.bio,
    image: toImage(dto.image),
  }
}

export function toHome(dto: SiteDto['home']): HomeView {
  return {
    heroImage: toImage(dto.heroImage),
    tagline: text(dto.tagline),
    lead: text(dto.lead),
    intro: dto.intro,
    primaryCta: toAction(dto.primaryCta),
    interiorImage: toImage(dto.interiorImage),
    sections: dto.sections,
    featuredServices: dto.featuredServices.map(toServiceSummary),
    featuredPriests: dto.featuredPriests.map(toPriest),
    seo: toSeo(dto.seo),
  }
}
