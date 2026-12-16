import { ORIGINAL_CONTACT } from './original-content'

/*
 * 本機示範資料（npm run db:seed:demo）。來源：初始提交的 src/data/events.ts（demoEvents）與 appointment.ts（示範時段）。
 * 全部明確標示「示範」，不是宮方公告或實際可預約時間；正式 seed 不使用這裡的任何資料。
 */

// 示範活動標題前綴：後台列表、官網標題與分享都看得出是示範
export const DEMO_TITLE_PREFIX = '【示範】'

export interface DemoEvent {
  // 原 slug；同時作為內容 key
  slug: string
  title: string
  // 相對於第一次建立當天（台北曆日）的天數；之後重跑不會改日期
  offsetDays: number
  startTime: string
  endTime: string
}

// 原 demoEvents
export const DEMO_EVENTS: readonly DemoEvent[] = [
  { slug: 'demo-qifu', title: '祈福法會', offsetDays: 9, startTime: '09:00', endTime: '11:30' },
  { slug: 'demo-buyun', title: '補運科儀', offsetDays: 23, startTime: '14:00', endTime: '16:00' },
  { slug: 'demo-wenchang', title: '文昌祈福', offsetDays: 41, startTime: '10:00', endTime: '12:00' },
  { slug: 'demo-pingan', title: '平安法會', offsetDays: -18, startTime: '09:00', endTime: '11:00' },
  { slug: 'demo-xieshen', title: '謝神科儀', offsetDays: -52, startTime: '15:00', endTime: '17:00' },
]

export const DEMO_EVENT_LOCATION = `本宮（${ORIGINAL_CONTACT.addressLine1}${ORIGINAL_CONTACT.addressLine2}${ORIGINAL_CONTACT.floor}）`
export const DEMO_EVENT_SUMMARY = '示範內容，非本宮實際公告。'
export const DEMO_EVENT_DESCRIPTION: readonly string[] = [
  '此為網站示範內容，用來展示法會頁面的版面與功能，並非本宮實際公告。',
  '實際法會日期、內容與報名方式，請透過官方 LINE 或電話洽詢本宮。',
]
export const DEMO_EVENT_REGISTRATION = '請透過官方 LINE 或電話洽詢報名方式。'

// ---------- 示範時段 ----------

// 從明天（台北）起連續建立的天數，與原示範相同
export const DEMO_SLOT_DAYS = 21

// 原示範時刻；每段一小時
export const DEMO_SLOT_TIMES: ReadonlyArray<{ startTime: string; endTime: string }> = [
  { startTime: '09:30', endTime: '10:30' },
  { startTime: '11:00', endTime: '12:00' },
  { startTime: '14:00', endTime: '15:00' },
  { startTime: '15:30', endTime: '16:30' },
  { startTime: '19:00', endTime: '20:00' },
]

export const DEMO_SLOT_CAPACITY = 1

// 後台時段的內部說明；只在後台可見
export const DEMO_SLOT_NOTE = '示範時段（db:seed:demo 建立，只供本機展示，非實際可預約時間）'

// 特殊日期服務只出現在明確加入的時段：示範資料把它們放在指定天數（相對明天）的上午兩個時段。
// 這些日期不代表實際的天赦日、鳳凰日或麒麟日
export const DEMO_SPECIAL_DATE_DAYS: Readonly<Record<string, number>> = {
  'tianshe-caiku': 4,
  'fenghuang-guiren': 8,
  'qilin-wenchang': 12,
}
export const DEMO_SPECIAL_DATE_SLOT_TIMES: readonly string[] = ['09:30', '11:00']

// ---------- 示範內部行程 ----------

// 後台行事曆的內部行程（不公開）。day 為相對明天的天數；放在示範時段之外，不與示範時段重疊。
// 已有同名行程就略過（不論日期），重跑不重複
export const DEMO_INTERNAL_SCHEDULES: ReadonlyArray<{
  title: string
  note: string | null
  day: number
  allDay: boolean
  startTime?: string
  endTime?: string
}> = [
  { title: `${DEMO_TITLE_PREFIX}場地整理`, note: '示範內部行程，只供本機展示', day: 2, allDay: false, startTime: '12:15', endTime: '13:45' },
  { title: `${DEMO_TITLE_PREFIX}宮務會議`, note: null, day: DEMO_SLOT_DAYS, allDay: true },
]
