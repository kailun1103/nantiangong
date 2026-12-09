import type { NavItem } from './types'

/*
 * 官網的 UI 常數。宮名、電話、LINE、地址、神明、服務與活動等營運內容
 * 一律由後台發布、經公開 API 取得（見 hooks/useSiteInfo.ts 與 lib/public-content），這裡不保留任何營運資料。
 */

/** 未經宮方確認的欄位顯示的洽詢提示 */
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
