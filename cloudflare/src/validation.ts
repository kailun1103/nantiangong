import { z } from 'zod'
import {
  CONTENT_LIMITS as l,
  DEFAULT_HEADER_THEME,
  HEADER_THEME_PRESETS,
  HEX_COLOR_PATTERN,
  PHONE_TEL_PATTERN,
  SLUG_PATTERN,
  TIME_PATTERN,
} from '../../apps/api/src/modules/content/content-limits'
import { isAllowedActionHref, isHttpsUrl } from '../../apps/api/src/modules/content/validation/links'
import { validateRichText } from '../../apps/api/src/modules/content/validation/rich-text'
import { isDateString } from '../../apps/api/src/common/time/taipei-time'

const text = (max: number) => z.string().refine((s) => [...s].length <= max)
const https = (max: number) => text(max).refine((s) => !s || isHttpsUrl(s))
const integer = (max: number) => z.number().int().nonnegative().max(max)
const sortOrder = integer(l.sortOrderMax)
const unit = z.number().min(0).max(1)
const link = z.strictObject({ label: text(l.actionLabel), href: text(l.actionHref).refine(isAllowedActionHref) }).nullable()
const image = z
  .strictObject({
    mediaId: z.uuid(),
    alt: text(l.imageAlt),
    focalX: unit,
    focalY: unit,
    zoom: z.number().min(l.imageZoom.min).max(l.imageZoom.max).optional(),
  })
  .nullable()
const seo = z.strictObject({ title: text(l.seoTitle), description: text(l.seoDescription), ogImage: image })
const rich = z
  .unknown()
  .transform((value, ctx) => {
    const result = validateRichText(value)
    if (result.ok) return result.doc
    ctx.addIssue({ code: 'custom', message: result.errors.join('、') })
    return z.NEVER
  })
  .nullable()
const time = z.string().regex(TIME_PATTERN).nullable()
const social = z.array(z.strictObject({ label: text(20), url: https(500) })).max(4)
const sections = z.enum(['hero', 'intro', 'services', 'events', 'priest', 'contact'])
const list = z.array(text(l.service.listItem)).max(l.service.listItems)
const schedule = z
  .strictObject({
    title: text(l.serviceSchedule.title),
    note: text(l.serviceSchedule.note),
    groups: z
      .array(
        z.strictObject({
          name: text(l.serviceSchedule.groupName),
          audience: text(l.serviceSchedule.audience),
          summary: text(l.serviceSchedule.summary),
          description: text(l.serviceSchedule.description),
          dates: z
            .array(z.string().refine(isDateString))
            .max(l.serviceSchedule.dates)
            .refine((dates) => new Set(dates).size === dates.length),
        }),
      )
      .max(l.serviceSchedule.groups),
    annualSignup: text(l.serviceSchedule.annualSignup),
  })
  .nullable()
const offerings = z
  .strictObject({
    title: text(l.serviceOfferings.title),
    placement: z.enum(['TOP', 'BOTTOM']),
    items: z
      .array(
        z.strictObject({
          name: text(l.serviceOfferings.name),
          description: text(l.serviceOfferings.description),
          when: text(l.serviceOfferings.when),
          fee: text(l.serviceOfferings.fee),
          image,
        }),
      )
      .max(l.serviceOfferings.items),
  })
  .nullable()
export const payloadSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('EVENT'),
    title: text(l.event.title),
    date: z.string().refine(isDateString).nullable(),
    startTime: time,
    endTime: time,
    location: text(l.event.location),
    summary: text(l.event.summary),
    description: rich,
    registration: text(l.event.registration),
    registrationLink: link,
    cover: image,
    isDemo: z.boolean(),
    sortOrder,
    seo,
  }),
  z.strictObject({
    kind: z.literal('DEITY'),
    name: text(l.deity.name),
    category: z.enum(['MAIN', 'COMPANION', 'GUARDIAN']),
    description: rich,
    image,
    statueCount: integer(l.deity.statueCountMax).nullable(),
    ancestralTemple: text(l.deity.ancestralTemple),
    sortOrder,
  }),
  z.strictObject({
    kind: z.literal('PRIEST'),
    name: text(l.priest.name),
    daoName: text(l.priest.daoName),
    lineage: text(l.priest.lineage),
    bio: rich,
    image,
    sortOrder,
  }),
  z.strictObject({
    kind: z.literal('SERVICE'),
    name: text(l.service.name),
    mark: text(l.service.mark),
    tagline: text(l.service.tagline),
    intro: rich,
    // 後來加的欄位：之前保存的服務沒有它，視為沒有節日與日期表
    schedule: schedule.default(null),
    // 同上：之前保存的服務沒有一格一項的辦理項目
    offerings: offerings.default(null),
    suitableFor: list,
    preparation: list,
    duration: text(l.service.duration),
    fee: text(l.service.fee),
    image,
    sortOrder,
    seo,
  }),
  z.strictObject({
    kind: z.literal('HOME'),
    heroImage: image,
    tagline: text(l.home.tagline),
    lead: text(l.home.lead),
    intro: rich,
    primaryCta: link,
    interiorImage: image,
    sections: z.array(z.strictObject({ type: sections, visible: z.boolean() })).max(6),
    featuredServiceIds: z.array(z.uuid()).max(l.home.featuredServices),
    featuredPriestIds: z.array(z.uuid()).max(l.home.featuredPriests),
    seo,
  }),
  z.strictObject({
    kind: z.literal('TEMPLE'),
    name: text(l.temple.name),
    shortName: text(l.temple.shortName),
    subName: text(l.temple.subName),
    lineage: text(l.temple.lineage),
    principles: z.array(text(l.temple.principle)).max(l.temple.principles),
    history: rich,
    image,
    mainDeityId: z.uuid().nullable(),
    seo,
  }),
  z.strictObject({
    kind: z.literal('SITE_SETTINGS'),
    phoneDisplay: text(l.site.phoneDisplay),
    phoneTel: z.union([z.literal(''), z.string().regex(PHONE_TEL_PATTERN)]),
    lineUrl: https(l.site.lineUrl),
    instagramAccounts: social,
    facebookAccounts: social,
    address: z.strictObject({ line1: text(l.site.addressLine1), line2: text(l.site.addressLine2), floor: text(l.site.floor) }),
    mapQuery: text(l.site.mapQuery),
    mrt: text(l.site.mrt),
    parking: text(l.site.parking),
    openingHours: text(l.site.openingHours),
    seo: z.strictObject({ siteTitle: text(l.site.siteTitle), description: text(l.seoDescription), ogImage: image }),
    privacyNotice: rich,
    bookingNotice: text(l.site.bookingNotice),
    bookingWindow: z.strictObject({
      startOffsetDays: integer(l.bookingWindow.startOffsetMax),
      days: integer(l.bookingWindow.daysMax).min(1),
    }),
    // 後來加的欄位：之前保存的網站資訊沒有它，視為米白
    headerTheme: z
      .strictObject({
        preset: z.enum(HEADER_THEME_PRESETS),
        customColor: z.union([z.literal(''), z.string().regex(HEX_COLOR_PATTERN)]),
      })
      .default({ ...DEFAULT_HEADER_THEME }),
    // 同上：之前保存的網站資訊沒有它，視為沒有橫幅
    servicesBanner: z.strictObject({ image, text: text(l.site.servicesBannerText) }).default({ image: null, text: '' }),
  }),
])
const slug = z.string().max(l.slug).regex(SLUG_PATTERN).optional()
export const createSchema = z.strictObject({ payload: payloadSchema, slug })
export const versionSchema = z.strictObject({ expectedVersion: z.int().positive() })
export const saveSchema = createSchema.extend({ ...versionSchema.shape, checkpoint: z.boolean().default(false) })
export const editMedia = versionSchema.extend({
  title: text(100).optional(),
  defaultAlt: text(200).optional(),
  category: text(30).optional(),
  tags: z.array(text(30)).max(20).optional(),
  focalX: unit.optional(),
  focalY: unit.optional(),
})
