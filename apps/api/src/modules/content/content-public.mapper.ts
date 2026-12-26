import { taipeiStartOfDay } from '../../common/time/taipei-time'
import { HEADER_THEME_PRESETS, HEX_COLOR_PATTERN } from './content-limits'
import { collectMediaRefs } from './content-refs'
import { type PublicMediaInfo, toPublicImage } from './public-image'
import type { RichTextDocDto, SeoDto } from './dto/common.dto'
import type {
  ContentPayload,
  DeityPayloadDto,
  EventPayloadDto,
  HomePayloadDto,
  PriestPayloadDto,
  ServiceOfferingsDto,
  ServicePayloadDto,
  ServiceScheduleDto,
  SiteHeaderThemeDto,
  SiteServicesBannerDto,
  SiteSettingsPayloadDto,
  TemplePayloadDto,
} from './dto/payloads.dto'
import type {
  PublicDeityDto,
  PublicEventDetailDto,
  PublicEventSummaryDto,
  PublicHeaderThemeDto,
  PublicHomeDto,
  PublicPriestDto,
  PublicSeoDto,
  PublicServiceBookingDto,
  PublicServiceDetailDto,
  PublicServiceOfferingsDto,
  PublicServiceScheduleDto,
  PublicServiceSummaryDto,
  PublicServicesBannerDto,
  PublicSiteDto,
  PublicSiteInfoDto,
  PublicTempleDto,
} from './dto/public.dto'
import { hasRichTextContent, validateRichText } from './validation/rich-text'

// 由 payload 組成公開 DTO 的純函式；公開 API 與預覽共用，確保形狀一致

export interface PublicEntry<P extends ContentPayload> {
  id: string
  slug: string
  payload: P
}

const MINUTE_MS = 60_000

/**
 * 頂端列配色。之前保存的網站資訊沒有這個欄位（Cloudflare 預覽站直接讀保存的 JSON，不補預設值），
 * 自訂卻沒有合格色碼時也一樣：一律回到米白，官網維持原本的樣子。
 */
export function publicHeaderTheme(theme: SiteHeaderThemeDto | undefined): PublicHeaderThemeDto {
  const paper: PublicHeaderThemeDto = { preset: 'PAPER', customColor: null }
  if (theme === undefined || !HEADER_THEME_PRESETS.includes(theme.preset)) return paper
  if (theme.preset !== 'CUSTOM') return { preset: theme.preset, customColor: null }
  return typeof theme.customColor === 'string' && HEX_COLOR_PATTERN.test(theme.customColor)
    ? { preset: 'CUSTOM', customColor: theme.customColor }
    : paper
}

/** 服務項目頁的橫幅。之前保存的網站資訊沒有這個欄位（Cloudflare 預覽站直接讀保存的 JSON，不補預設值），視為沒有 */
export function publicServicesBanner(
  banner: SiteServicesBannerDto | undefined,
  media: Map<string, PublicMediaInfo>,
): PublicServicesBannerDto {
  return { image: toPublicImage(banner?.image ?? null, media), text: nullIfBlank(banner?.text ?? '') }
}

function nullIfBlank(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * 節日與日期表：沒有名稱的節日不公開，日期由早到晚。
 * 之前保存的服務沒有這個欄位（Cloudflare 預覽站直接讀保存的 JSON，不補預設值），視為沒有。
 */
export function publicSchedule(schedule: ServiceScheduleDto | null | undefined): PublicServiceScheduleDto | null {
  if (!schedule) return null
  const groups = schedule.groups
    .filter((group) => group.name.trim() !== '')
    .map((group) => ({
      name: group.name.trim(),
      audience: nullIfBlank(group.audience),
      summary: nullIfBlank(group.summary),
      description: nullIfBlank(group.description),
      dates: [...group.dates].sort(),
    }))
  const annualSignup = nullIfBlank(schedule.annualSignup)
  if (groups.length === 0 && annualSignup === null) return null
  return { title: nullIfBlank(schedule.title), note: nullIfBlank(schedule.note), groups, annualSignup }
}

/**
 * 服務頁一格一項的辦理項目。沒有名稱的格子還沒填好，不公開；全部都沒填就整塊不顯示。
 * 之前保存的服務沒有這個欄位（Cloudflare 預覽站直接讀保存的 JSON，不補預設值），視為沒有。
 */
export function publicOfferings(
  offerings: ServiceOfferingsDto | null | undefined,
  media: Map<string, PublicMediaInfo>,
): PublicServiceOfferingsDto | null {
  const items = (offerings?.items ?? [])
    .filter((item) => item.name.trim() !== '')
    .map((item) => ({
      name: item.name.trim(),
      description: nullIfBlank(item.description),
      when: nullIfBlank(item.when),
      fee: nullIfBlank(item.fee),
      image: toPublicImage(item.image, media),
    }))
  if (!offerings || items.length === 0) return null
  return { title: nullIfBlank(offerings.title), placement: offerings.placement, items }
}

function richTextOrNull(doc: RichTextDocDto | null): RichTextDocDto | null {
  if (doc === null) return null
  const result = validateRichText(doc)
  if (!result.ok || !hasRichTextContent(result.doc)) return null
  return doc
}

export function mediaIdsOf(payloads: Iterable<ContentPayload>): string[] {
  const ids: string[] = []
  for (const payload of payloads) for (const ref of collectMediaRefs(payload)) ids.push(ref.mediaId)
  return ids
}

export class PublicMapper {
  constructor(
    private readonly media: Map<string, PublicMediaInfo>,
    private readonly now: Date,
  ) {}

  seo(seo: SeoDto): PublicSeoDto {
    return {
      title: nullIfBlank(seo.title),
      description: nullIfBlank(seo.description),
      ogImage: toPublicImage(seo.ogImage, this.media),
    }
  }

  serviceSummary(entry: PublicEntry<ServicePayloadDto>, booking: PublicServiceBookingDto): PublicServiceSummaryDto {
    const payload = entry.payload
    return {
      id: entry.id,
      slug: entry.slug,
      name: payload.name,
      mark: payload.mark,
      tagline: payload.tagline,
      image: toPublicImage(payload.image, this.media),
      sortOrder: payload.sortOrder,
      booking,
    }
  }

  serviceDetail(entry: PublicEntry<ServicePayloadDto>, booking: PublicServiceBookingDto): PublicServiceDetailDto {
    const payload = entry.payload
    return {
      ...this.serviceSummary(entry, booking),
      intro: richTextOrNull(payload.intro),
      schedule: publicSchedule(payload.schedule),
      offerings: publicOfferings(payload.offerings, this.media),
      suitableFor: payload.suitableFor.filter((item) => item.trim() !== ''),
      preparation: payload.preparation.filter((item) => item.trim() !== ''),
      duration: nullIfBlank(payload.duration),
      fee: nullIfBlank(payload.fee),
      seo: this.seo(payload.seo),
    }
  }

  eventSummary(entry: PublicEntry<EventPayloadDto>, fallbackDate: string): PublicEventSummaryDto {
    const payload = entry.payload
    const date = payload.date ?? fallbackDate
    return {
      id: entry.id,
      slug: entry.slug,
      title: payload.title,
      date,
      startTime: payload.startTime,
      endTime: payload.endTime,
      location: payload.location,
      summary: payload.summary,
      cover: toPublicImage(payload.cover, this.media),
      upcoming: eventEnd(date, payload.endTime).getTime() >= this.now.getTime(),
      isDemo: payload.isDemo,
    }
  }

  eventDetail(entry: PublicEntry<EventPayloadDto>, fallbackDate: string): PublicEventDetailDto {
    const payload = entry.payload
    return {
      ...this.eventSummary(entry, fallbackDate),
      description: richTextOrNull(payload.description),
      registration: nullIfBlank(payload.registration),
      registrationLink: payload.registrationLink === null ? null : { ...payload.registrationLink },
      seo: this.seo(payload.seo),
    }
  }

  deity(entry: PublicEntry<DeityPayloadDto>): PublicDeityDto {
    const payload = entry.payload
    const main = payload.category === 'MAIN'
    return {
      id: entry.id,
      slug: entry.slug,
      name: payload.name,
      category: payload.category,
      description: richTextOrNull(payload.description),
      image: toPublicImage(payload.image, this.media),
      statueCount: main ? payload.statueCount : null,
      ancestralTemple: main ? nullIfBlank(payload.ancestralTemple) : null,
      sortOrder: payload.sortOrder,
    }
  }

  priest(entry: PublicEntry<PriestPayloadDto>): PublicPriestDto {
    const payload = entry.payload
    return {
      id: entry.id,
      slug: entry.slug,
      name: payload.name,
      daoName: nullIfBlank(payload.daoName),
      lineage: nullIfBlank(payload.lineage),
      bio: richTextOrNull(payload.bio),
      image: toPublicImage(payload.image, this.media),
      sortOrder: payload.sortOrder,
    }
  }

  siteInfo(temple: TemplePayloadDto, settings: SiteSettingsPayloadDto): PublicSiteInfoDto {
    const { line1, line2, floor } = settings.address
    const address = `${line1}${line2}${floor}`
    const mapQuery = settings.mapQuery.trim() || address
    return {
      templeName: temple.name,
      shortName: temple.shortName,
      subName: temple.subName,
      phoneDisplay: settings.phoneDisplay,
      phoneHref: settings.phoneTel === '' ? '' : `tel:${settings.phoneTel}`,
      lineUrl: settings.lineUrl,
      instagramAccounts: settings.instagramAccounts
        .filter((account) => account.url.trim() !== '')
        .map((account) => ({ label: account.label.trim(), url: account.url })),
      facebookAccounts: settings.facebookAccounts
        .filter((account) => account.url.trim() !== '')
        .map((account) => ({ label: account.label.trim(), url: account.url })),
      address,
      addressLine1: line1,
      addressLine2: line2,
      floor: nullIfBlank(floor),
      mapQuery,
      mapsEmbedUrl: `https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&output=embed`,
      mapsDirectionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapQuery)}`,
      mrt: nullIfBlank(settings.mrt),
      parking: nullIfBlank(settings.parking),
      openingHours: nullIfBlank(settings.openingHours),
    }
  }

  temple(temple: TemplePayloadDto, mainDeity: PublicDeityDto | null): PublicTempleDto {
    return {
      name: temple.name,
      shortName: temple.shortName,
      subName: temple.subName,
      lineage: nullIfBlank(temple.lineage),
      principles: temple.principles.filter((item) => item.trim() !== ''),
      history: richTextOrNull(temple.history),
      image: toPublicImage(temple.image, this.media),
      mainDeity,
      seo: this.seo(temple.seo),
    }
  }

  home(home: HomePayloadDto, featuredServices: PublicServiceSummaryDto[], featuredPriests: PublicPriestDto[]): PublicHomeDto {
    return {
      heroImage: toPublicImage(home.heroImage, this.media, { hero: true }),
      tagline: nullIfBlank(home.tagline),
      lead: nullIfBlank(home.lead),
      intro: richTextOrNull(home.intro),
      primaryCta: home.primaryCta === null || home.primaryCta.label.trim() === '' ? null : { ...home.primaryCta },
      interiorImage: toPublicImage(home.interiorImage, this.media),
      sections: home.sections.filter((section) => section.visible).map((section) => section.type),
      featuredServices,
      featuredPriests,
      seo: this.seo(home.seo),
    }
  }

  site(input: {
    home: HomePayloadDto
    temple: TemplePayloadDto
    settings: SiteSettingsPayloadDto
    mainDeity: PublicDeityDto | null
    featuredServices: PublicServiceSummaryDto[]
    featuredPriests: PublicPriestDto[]
  }): PublicSiteDto {
    const { settings } = input
    return {
      info: this.siteInfo(input.temple, settings),
      temple: this.temple(input.temple, input.mainDeity),
      home: this.home(input.home, input.featuredServices, input.featuredPriests),
      seo: {
        siteTitle: settings.seo.siteTitle.trim() || input.temple.name,
        description: settings.seo.description,
        ogImage: toPublicImage(settings.seo.ogImage, this.media),
      },
      privacyNotice: richTextOrNull(settings.privacyNotice),
      bookingNotice: nullIfBlank(settings.bookingNotice),
      bookingWindow: { startOffsetDays: settings.bookingWindow.startOffsetDays, days: settings.bookingWindow.days },
      headerTheme: publicHeaderTheme(settings.headerTheme as SiteHeaderThemeDto | undefined),
      servicesBanner: publicServicesBanner(settings.servicesBanner as SiteServicesBannerDto | undefined, this.media),
    }
  }
}

// 活動開始的時間點（台北）：未填開始時間視為當天 00:00
export function eventStart(date: string, startTime: string | null): Date {
  return new Date(taipeiStartOfDay(date).getTime() + minutesOf(startTime ?? '00:00') * MINUTE_MS)
}

// 活動結束的時間點：有結束時間用結束時間，否則視為當天結束（23:59:59.999），整天都算即將舉行
export function eventEnd(date: string, endTime: string | null): Date {
  const start = taipeiStartOfDay(date).getTime()
  if (endTime === null) return new Date(start + 24 * 60 * MINUTE_MS - 1)
  return new Date(start + minutesOf(endTime) * MINUTE_MS)
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

// 公開排序：順序小的在前，相同時依 slug
export function bySortOrder<T extends { sortOrder: number; slug: string }>(a: T, b: T): number {
  return a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug)
}
