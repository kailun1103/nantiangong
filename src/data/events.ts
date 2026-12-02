import { contact, siteConfig } from './site'
import type { TempleEvent } from './types'
import { addDays, combineDateTime, startOfToday, toISODate } from '../lib/date'

/**
 * 正式法會資料：請在此新增（isDemo: false）。
 * date 使用 YYYY-MM-DD，startTime / endTime 使用 HH:mm。
 */
const officialEvents: TempleEvent[] = []

/* ---------- 示範資料：日期依今天自動推算，僅供展示版面與功能 ---------- */
const LOCATION = `本宮（${contact.address}）`
const DEMO_DESCRIPTION = [
  '此為網站示範內容，用來展示法會頁面的版面與功能，並非本宮實際公告。',
  '實際法會日期、內容與報名方式，請透過官方 LINE 或電話洽詢本宮。',
]
const DEMO_REGISTRATION = '請透過官方 LINE 或電話洽詢報名方式。'

function demo(slug: string, title: string, offsetDays: number, startTime: string, endTime: string): TempleEvent {
  return {
    slug,
    title,
    date: toISODate(addDays(startOfToday(), offsetDays)),
    startTime,
    endTime,
    location: LOCATION,
    summary: '示範內容，非本宮實際公告。',
    description: DEMO_DESCRIPTION,
    registration: DEMO_REGISTRATION,
    isDemo: true,
  }
}

const demoEvents: TempleEvent[] = [
  demo('demo-qifu', '祈福法會', 9, '09:00', '11:30'),
  demo('demo-buyun', '補運科儀', 23, '14:00', '16:00'),
  demo('demo-wenchang', '文昌祈福', 41, '10:00', '12:00'),
  demo('demo-pingan', '平安法會', -18, '09:00', '11:00'),
  demo('demo-xieshen', '謝神科儀', -52, '15:00', '17:00'),
]

export function getAllEvents(): TempleEvent[] {
  return siteConfig.showDemoEvents ? [...officialEvents, ...demoEvents] : officialEvents
}

const startOf = (e: TempleEvent) => combineDateTime(e.date, e.startTime).getTime()
const endOf = (e: TempleEvent) => combineDateTime(e.date, e.endTime ?? e.startTime).getTime()

export function isEventUpcoming(e: TempleEvent, now = new Date()): boolean {
  return endOf(e) >= now.getTime()
}

/** 即將舉行：日期近的在前 */
export function getUpcomingEvents(now = new Date()): TempleEvent[] {
  return getAllEvents()
    .filter((e) => isEventUpcoming(e, now))
    .sort((a, b) => startOf(a) - startOf(b))
}

/** 已結束：最近結束的在前 */
export function getPastEvents(now = new Date()): TempleEvent[] {
  return getAllEvents()
    .filter((e) => !isEventUpcoming(e, now))
    .sort((a, b) => startOf(b) - startOf(a))
}

export function getEventBySlug(slug: string | undefined): TempleEvent | undefined {
  return getAllEvents().find((e) => e.slug === slug)
}
