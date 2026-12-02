import type { NavItem, Priest } from './types'

/**
 * 網站開關
 * 正式上線前請確認：
 * - showDemoEvents：示範法會，正式上線前改為 false
 * - showDraftDescriptions：神明介紹草稿，宮方審閱前請改為 false
 */
export const siteConfig = {
  showDemoEvents: true,
  showDraftDescriptions: true,
}

export const temple = {
  name: '南天宮道士壇・禾光道室',
  shortName: '南天宮',
  subName: '道士壇・禾光道室',
  principles: ['仁', '義', '禮', '智', '信'],
  lineage: '台北正一道派',
}

export const contact = {
  address: '台北市文山區景福街162號2樓',
  addressLine1: '台北市文山區',
  addressLine2: '景福街162號',
  floor: '2樓',
  mapQuery: '台北市文山區景福街162號',
  phoneDisplay: '0965-393-245',
  phoneHref: 'tel:+886965393245',
  lineUrl: 'https://lin.ee/4RnJgLD',
  mrt: '捷運松山新店線（綠線）景美站3號出口，步行約10分鐘',
  /** 待確認，確認後填入字串 */
  openingHours: undefined as string | undefined,
  /** 待確認，確認後填入字串 */
  parking: undefined as string | undefined,
}

export const mapsEmbedUrl = `https://www.google.com/maps?q=${encodeURIComponent(contact.mapQuery)}&output=embed`
export const mapsDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(contact.mapQuery)}`

export const priest: Priest = {
  name: '陳聖禾',
  daoName: '羅迺',
  lineage: '台北正一道派',
}

export const FALLBACK = {
  info: '詳細資訊請洽本宮',
  fee: '費用請洽詢',
  visit: '參訪前請先聯繫確認',
} as const

export const navItems: NavItem[] = [
  { to: '/', label: '首頁' },
  { to: '/about', label: '關於本宮' },
  { to: '/services', label: '服務項目' },
  { to: '/events', label: '法會活動' },
  { to: '/appointment', label: '線上預約' },
  { to: '/contact', label: '聯絡交通' },
]

export const DEFAULT_DESCRIPTION =
  '南天宮道士壇・禾光道室主祀文衡聖帝，祖廟為台南漚汪文衡殿，屬台北正一道派。位於台北市文山區景福街，捷運景美站步行約 10 分鐘。'
