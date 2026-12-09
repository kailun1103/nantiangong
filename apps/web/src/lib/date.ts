/*
 * 日期工具：網站一律以台北時間（Asia/Taipei）判斷「今天」與時刻。
 * - YYYY-MM-DD 字串視為「曆日」，不帶時區；計算時用 UTC 欄位運算，避免受瀏覽器或伺服器所在時區影響。
 * - 伺服器（SSR）與瀏覽器（hydration）因此對同一個時間點得到相同結果。
 * - 台北自 1979 年起不實施日光節約時間，固定為 UTC+8，時刻換算直接使用固定位移。
 */

export const TAIPEI_TIME_ZONE = 'Asia/Taipei'

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const HH_MM = /^(\d{2}):(\d{2})$/

const pad = (n: number) => String(n).padStart(2, '0')

interface CalendarDate {
  year: number
  month: number
  day: number
}

/** 解析 YYYY-MM-DD；格式或日期不存在（例如 2 月 30 日）時丟出錯誤，不默默換算成別天 */
function parseCalendarDate(iso: string): CalendarDate {
  const match = ISO_DATE.exec(iso)
  if (!match) throw new RangeError(`日期格式必須是 YYYY-MM-DD：${iso}`)
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new RangeError(`日期不存在：${iso}`)
  }
  return { year, month, day }
}

function formatCalendarDate(utcMidnight: Date): string {
  return `${utcMidnight.getUTCFullYear()}-${pad(utcMidnight.getUTCMonth() + 1)}-${pad(utcMidnight.getUTCDate())}`
}

/** 某個時間點在台北的曆日（YYYY-MM-DD） */
export function toTaipeiISODate(instant: Date): string {
  return formatCalendarDate(new Date(instant.getTime() + TAIPEI_OFFSET_MS))
}

/** 台北的今天（YYYY-MM-DD） */
export function taipeiToday(now: Date = new Date()): string {
  return toTaipeiISODate(now)
}

/** 曆日加減天數，跨月、跨年都以曆日計算 */
export function addDays(iso: string, days: number): string {
  const { year, month, day } = parseCalendarDate(iso)
  return formatCalendarDate(new Date(Date.UTC(year, month - 1, day + days)))
}

/** 兩個曆日相差的天數（to − from） */
export function diffDays(fromIso: string, toIso: string): number {
  const from = parseCalendarDate(fromIso)
  const to = parseCalendarDate(toIso)
  return Math.round((Date.UTC(to.year, to.month - 1, to.day) - Date.UTC(from.year, from.month - 1, from.day)) / DAY_MS)
}

/**
 * 台北曆日加上 HH:mm 對應的時間點。
 * 沒有時間時視為當天結束（23:59:59.999），用於「活動在當天結束前都算即將舉行」。
 */
export function combineDateTime(iso: string, time?: string): Date {
  const { year, month, day } = parseCalendarDate(iso)
  if (!time) return new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999) - TAIPEI_OFFSET_MS)
  const match = HH_MM.exec(time)
  if (!match) throw new RangeError(`時間格式必須是 HH:mm：${time}`)
  return new Date(Date.UTC(year, month - 1, day, Number(match[1]), Number(match[2])) - TAIPEI_OFFSET_MS)
}

export function dateParts(iso: string) {
  const { year, month, day } = parseCalendarDate(iso)
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return { year, month, day, weekday }
}

/** 2026年12月6日（日） */
export function formatDate(iso: string): string {
  const { year, month, day, weekday } = dateParts(iso)
  return `${year}年${month}月${day}日（${weekday}）`
}

export function formatTimeRange(start?: string, end?: string): string | undefined {
  if (!start) return undefined
  return end ? `${start}–${end}` : start
}

/** 時間點換成台北的曆日與時分，用於顯示 API 傳回的 ISO 時間 */
export function taipeiParts(instant: Date) {
  const shifted = new Date(instant.getTime() + TAIPEI_OFFSET_MS)
  return {
    date: formatCalendarDate(shifted),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  }
}

/** 接受 Date 或 ISO 字串；無法解析時丟出錯誤，避免畫面顯示 Invalid Date */
export function toInstant(value: Date | string): Date {
  const instant = typeof value === 'string' ? new Date(value) : value
  if (Number.isNaN(instant.getTime())) throw new RangeError(`無法解析的時間：${String(value)}`)
  return instant
}
