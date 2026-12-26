import { parseDateLines } from '../../../components/admin/content/model/dateLines'
import { InvalidResponseError } from '../../../lib/api/errors'
import { isHexColor } from '../../../lib/headerTheme'
import { normalizeRichTextDoc } from '../../../lib/rich-text-editor/normalize'
import type { RichTextDoc } from '../../../lib/rich-text-editor/allowlist'
import type { ContentMediaRef } from '../../../components/admin/content/model/media'
import { CONTENT_LIMITS } from '../../../components/admin/content/model/limits'
import {
  DEITY_CATEGORIES,
  HEADER_THEME_PRESETS,
  HOME_SECTION_TYPES,
  type ActionLink,
  type DeityCategory,
  type DeityPayload,
  type EventPayload,
  type HomePayload,
  type HomeSection,
  type SocialAccountInput,
  type PayloadByApiKind,
  type PriestPayload,
  type SeoPayload,
  type ServiceOfferingsInput,
  type ServicePayload,
  type ServiceScheduleInput,
  type SiteHeaderTheme,
  type SiteSettingsPayload,
  type TemplePayload,
} from '../../../components/admin/content/model/payloads'
import type { ApiContentKind } from '../../../pages/admin/content/kinds'

/*
 * API 回傳的 payload（JSON）→ 編輯器使用的完整物件。
 * 草稿可以不完整，缺少或型別不符的欄位補上空值，讓表單永遠拿到完整形狀；
 * 長文經 allowlist 正規化（與後端相同的節點與標記）。kind 與預期不同視為契約錯誤。
 */

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function nullableStr(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function int(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function nullableInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function strList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function unit(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0.5
  return Math.min(1, Math.max(0, n))
}

/** 放大倍率；舊資料沒有此欄位時為 1 */
function zoom(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 1
  return Math.min(CONTENT_LIMITS.imageZoom.max, Math.max(CONTENT_LIMITS.imageZoom.min, n))
}

export function parseMediaRef(value: unknown): ContentMediaRef | null {
  if (!isRecord(value) || typeof value.mediaId !== 'string' || !value.mediaId) return null
  return { mediaId: value.mediaId, alt: str(value.alt), focalX: unit(value.focalX), focalY: unit(value.focalY), zoom: zoom(value.zoom) }
}

function actionLink(value: unknown): ActionLink | null {
  if (!isRecord(value)) return null
  return { label: str(value.label), href: str(value.href) }
}

function richText(value: unknown): RichTextDoc | null {
  return value === null || value === undefined ? null : normalizeRichTextDoc(value)
}

function seo(value: unknown): SeoPayload {
  const record = isRecord(value) ? value : {}
  return { title: str(record.title), description: str(record.description), ogImage: parseMediaRef(record.ogImage) }
}

function record(value: unknown): JsonRecord {
  return isRecord(value) ? value : {}
}

function socialAccounts(value: unknown): SocialAccountInput[] {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord).map((item) => ({ label: str(item.label), url: str(item.url) }))
}

/** 節日與日期表：舊資料沒有此欄位時為 null */
function serviceSchedule(value: unknown): ServiceScheduleInput | null {
  if (!isRecord(value)) return null
  const groups = Array.isArray(value.groups) ? value.groups.filter(isRecord) : []
  return {
    title: str(value.title),
    note: str(value.note),
    groups: groups.map((group) => ({
      name: str(group.name),
      audience: str(group.audience),
      summary: str(group.summary),
      description: str(group.description),
      // 只留有效日期並排序（各日期都帶年份，預設年份用不到）
      dates: parseDateLines(strList(group.dates).join('\n'), 0).dates,
    })),
    annualSignup: str(value.annualSignup),
  }
}

function serviceOfferings(value: unknown): ServiceOfferingsInput | null {
  if (!isRecord(value)) return null
  const items = Array.isArray(value.items) ? value.items.filter(isRecord) : []
  return {
    title: str(value.title),
    placement: value.placement === 'BOTTOM' ? 'BOTTOM' : 'TOP',
    items: items.map((item) => ({
      name: str(item.name),
      description: str(item.description),
      when: str(item.when),
      fee: str(item.fee),
      image: parseMediaRef(item.image),
    })),
  }
}

function deityCategory(value: unknown): DeityCategory {
  return DEITY_CATEGORIES.find((category) => category === value) ?? 'MAIN'
}

/**
 * 頂端列配色：舊資料沒有此欄位、或配色不認得時視為米白（原本的樣子）；
 * 合格色碼轉成小寫，其他文字原樣保留（表單會提示重新選擇），不是文字時視為未選。
 */
function headerTheme(value: unknown): SiteHeaderTheme {
  const raw = record(value)
  const preset = HEADER_THEME_PRESETS.find((candidate) => candidate === raw.preset) ?? 'PAPER'
  const color = str(raw.customColor)
  return { preset, customColor: isHexColor(color) ? color.trim().toLowerCase() : color }
}

/** 首頁區塊：保留伺服器順序，缺少的區塊補在最後（隱藏） */
function homeSections(value: unknown): HomeSection[] {
  const result: HomeSection[] = []
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!isRecord(item)) continue
      const type = HOME_SECTION_TYPES.find((candidate) => candidate === item.type)
      if (type && !result.some((section) => section.type === type)) result.push({ type, visible: item.visible === true })
    }
  }
  for (const type of HOME_SECTION_TYPES) {
    if (!result.some((section) => section.type === type)) result.push({ type, visible: false })
  }
  return result
}

const PARSERS: { [K in ApiContentKind]: (raw: JsonRecord) => PayloadByApiKind[K] } = {
  HOME: (raw): HomePayload => ({
    kind: 'HOME',
    heroImage: parseMediaRef(raw.heroImage),
    tagline: str(raw.tagline),
    lead: str(raw.lead),
    intro: richText(raw.intro),
    primaryCta: actionLink(raw.primaryCta),
    interiorImage: parseMediaRef(raw.interiorImage),
    sections: homeSections(raw.sections),
    featuredServiceIds: strList(raw.featuredServiceIds),
    featuredPriestIds: strList(raw.featuredPriestIds),
    seo: seo(raw.seo),
  }),
  TEMPLE: (raw): TemplePayload => ({
    kind: 'TEMPLE',
    name: str(raw.name),
    shortName: str(raw.shortName),
    subName: str(raw.subName),
    lineage: str(raw.lineage),
    principles: strList(raw.principles),
    history: richText(raw.history),
    image: parseMediaRef(raw.image),
    mainDeityId: nullableStr(raw.mainDeityId),
    seo: seo(raw.seo),
  }),
  SITE_SETTINGS: (raw): SiteSettingsPayload => {
    const address = record(raw.address)
    const siteSeo = record(raw.seo)
    const windowRaw = record(raw.bookingWindow)
    const banner = record(raw.servicesBanner)
    return {
      kind: 'SITE_SETTINGS',
      phoneDisplay: str(raw.phoneDisplay),
      phoneTel: str(raw.phoneTel),
      lineUrl: str(raw.lineUrl),
      instagramAccounts: socialAccounts(raw.instagramAccounts),
      facebookAccounts: socialAccounts(raw.facebookAccounts),
      address: { line1: str(address.line1), line2: str(address.line2), floor: str(address.floor) },
      mapQuery: str(raw.mapQuery),
      mrt: str(raw.mrt),
      parking: str(raw.parking),
      openingHours: str(raw.openingHours),
      seo: { siteTitle: str(siteSeo.siteTitle), description: str(siteSeo.description), ogImage: parseMediaRef(siteSeo.ogImage) },
      privacyNotice: richText(raw.privacyNotice),
      bookingNotice: str(raw.bookingNotice),
      bookingWindow: { startOffsetDays: int(windowRaw.startOffsetDays), days: int(windowRaw.days) },
      headerTheme: headerTheme(raw.headerTheme),
      servicesBanner: { image: parseMediaRef(banner.image), text: str(banner.text) },
    }
  },
  SERVICE: (raw): ServicePayload => ({
    kind: 'SERVICE',
    name: str(raw.name),
    mark: str(raw.mark),
    tagline: str(raw.tagline),
    intro: richText(raw.intro),
    schedule: serviceSchedule(raw.schedule),
    offerings: serviceOfferings(raw.offerings),
    suitableFor: strList(raw.suitableFor),
    preparation: strList(raw.preparation),
    duration: str(raw.duration),
    fee: str(raw.fee),
    image: parseMediaRef(raw.image),
    sortOrder: int(raw.sortOrder),
    seo: seo(raw.seo),
  }),
  EVENT: (raw): EventPayload => ({
    kind: 'EVENT',
    title: str(raw.title),
    date: nullableStr(raw.date),
    startTime: nullableStr(raw.startTime),
    endTime: nullableStr(raw.endTime),
    location: str(raw.location),
    summary: str(raw.summary),
    description: richText(raw.description),
    registration: str(raw.registration),
    registrationLink: actionLink(raw.registrationLink),
    cover: parseMediaRef(raw.cover),
    isDemo: raw.isDemo === true,
    sortOrder: int(raw.sortOrder),
    seo: seo(raw.seo),
  }),
  DEITY: (raw): DeityPayload => ({
    kind: 'DEITY',
    name: str(raw.name),
    category: deityCategory(raw.category),
    description: richText(raw.description),
    image: parseMediaRef(raw.image),
    statueCount: nullableInt(raw.statueCount),
    ancestralTemple: str(raw.ancestralTemple),
    sortOrder: int(raw.sortOrder),
  }),
  PRIEST: (raw): PriestPayload => ({
    kind: 'PRIEST',
    name: str(raw.name),
    daoName: str(raw.daoName),
    lineage: str(raw.lineage),
    bio: richText(raw.bio),
    image: parseMediaRef(raw.image),
    sortOrder: int(raw.sortOrder),
  }),
}

/** 依種類轉換 payload；kind 不符丟出 InvalidResponseError */
export function parsePayload<K extends ApiContentKind>(kind: K, raw: unknown): PayloadByApiKind[K] {
  if (!isRecord(raw)) throw new InvalidResponseError('內容格式不正確')
  if (raw.kind !== kind) throw new InvalidResponseError(`內容種類不符（預期 ${kind}）`)
  return PARSERS[kind](raw)
}
