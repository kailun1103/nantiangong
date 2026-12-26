// 內容欄位上限（後台表單與後端驗證共用；前端由 OpenAPI 的 maxLength 等取得）
export const CONTENT_LIMITS = {
  slug: 80,
  imageAlt: 200,
  // 圖片在版面內的放大倍率（1 為填滿版面框，不放大）
  imageZoom: { min: 1, max: 3 },
  seoTitle: 70,
  seoDescription: 200,
  actionLabel: 20,
  actionHref: 2048,
  sortOrderMax: 100_000,
  home: { tagline: 100, lead: 200, featuredServices: 12, featuredPriests: 6 },
  temple: { name: 60, shortName: 20, subName: 40, lineage: 40, principles: 10, principle: 10 },
  site: {
    phoneDisplay: 30,
    lineUrl: 500,
    instagramAccounts: 4,
    instagramLabel: 20,
    instagramUrl: 500,
    facebookAccounts: 4,
    facebookLabel: 20,
    facebookUrl: 500,
    addressLine1: 60,
    addressLine2: 80,
    floor: 20,
    mapQuery: 120,
    mrt: 200,
    parking: 200,
    openingHours: 200,
    siteTitle: 60,
    bookingNotice: 1000,
    servicesBannerText: 200,
  },
  service: { name: 40, mark: 2, tagline: 120, listItems: 20, listItem: 100, duration: 60, fee: 100 },
  // 服務頁的節日與日期表（例如麒麟日、鳳凰日）：最多四個節日並排，每個節日一年的日期
  serviceSchedule: { title: 40, note: 200, groups: 4, groupName: 20, audience: 20, summary: 60, description: 300, dates: 40, annualSignup: 500 },
  // 服務頁的項目格子（例如天赦日的其他補財庫法事、專項吉事的四大格）
  serviceOfferings: { title: 40, items: 12, name: 40, description: 500, when: 60, fee: 100 },
  event: { title: 120, location: 120, summary: 240, registration: 500 },
  deity: { name: 40, ancestralTemple: 60, statueCountMax: 9999 },
  priest: { name: 40, daoName: 40, lineage: 40 },
  bookingWindow: { startOffsetMin: 0, startOffsetMax: 14, daysMin: 1, daysMax: 180 },
  unpublishReason: 300,
} as const

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
// tel: 用的電話值，例如 +886965393245
export const PHONE_TEL_PATTERN = /^\+?[0-9]{6,15}$/

export const DEFAULT_BOOKING_WINDOW = { startOffsetDays: 1, days: 30 } as const

// 官網頂端列配色：四組預設，或 CUSTOM（自訂底色，字與按鈕顏色由官網自動搭配）
export const HEADER_THEME_PRESETS = ['PAPER', 'SAND', 'INK', 'VERMILION', 'CUSTOM'] as const
export type HeaderThemePreset = (typeof HEADER_THEME_PRESETS)[number]
// 自訂底色：#RRGGBB；保存時一律小寫
export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/
// 舊版網站資訊沒有這個欄位，視為米白（原本的樣子）
export const DEFAULT_HEADER_THEME = { preset: 'PAPER', customColor: '' } as const
