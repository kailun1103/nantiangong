// 台北時間工具。業務日期一律以 Asia/Taipei 判斷；日期字串格式為 YYYY-MM-DD。
// 台灣自 1979 年起固定 UTC+8、無日光節約時間，因此以固定位移計算，結果可預期且不受主機時區影響。

export const TAIPEI_TIME_ZONE = 'Asia/Taipei'
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export type DateString = string

export interface InstantRange {
  // 含起點
  start: Date
  // 不含終點（下一天台北 00:00）
  end: Date
}

export function isDateString(value: string): boolean {
  return parseDateString(value) !== undefined
}

// 某個時間點在台北的日期，例如 2026-12-08T17:00:00Z → '2026-12-09'
export function toTaipeiDateString(instant: Date): DateString {
  const shifted = new Date(instant.getTime() + TAIPEI_OFFSET_MS)
  return formatUtcDate(shifted)
}

// 台北的「今天」
export function taipeiToday(now: Date = new Date()): DateString {
  return toTaipeiDateString(now)
}

// 台北某日的起訖 instant：[當日 00:00, 次日 00:00)，可直接用於 timestamptz 範圍查詢
export function taipeiDayRange(date: DateString): InstantRange {
  const start = taipeiStartOfDay(date)
  return { start, end: new Date(start.getTime() + DAY_MS) }
}

// 台北某日 00:00 的 instant
export function taipeiStartOfDay(date: DateString): Date {
  const parts = requireDateParts(date)
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day) - TAIPEI_OFFSET_MS)
}

// 日期加減天數（以日曆日計算），例如 addDays('2026-12-31', 1) → '2027-01-01'
export function addDays(date: DateString, days: number): DateString {
  if (!Number.isInteger(days)) throw new RangeError(`天數必須是整數：${days}`)
  const parts = requireDateParts(date)
  return formatUtcDate(new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days)))
}

// 台北時間的顯示字串，例如 '2026-12-09 01:00'（Email、紀錄用）
export function formatTaipeiDateTime(instant: Date): string {
  const shifted = new Date(instant.getTime() + TAIPEI_OFFSET_MS)
  const hours = String(shifted.getUTCHours()).padStart(2, '0')
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0')
  return `${formatUtcDate(shifted)} ${hours}:${minutes}`
}

// 兩個日期相差的日曆天數（b - a）
export function diffDays(a: DateString, b: DateString): number {
  return Math.round((taipeiStartOfDay(b).getTime() - taipeiStartOfDay(a).getTime()) / DAY_MS)
}

interface DateParts {
  year: number
  month: number
  day: number
}

function parseDateString(value: string): DateParts | undefined {
  const match = DATE_PATTERN.exec(value)
  if (match === null) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const probe = new Date(Date.UTC(year, month - 1, day))
  // 排除 2026-02-30 這類不存在的日期
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return undefined
  }
  return { year, month, day }
}

function requireDateParts(value: string): DateParts {
  const parts = parseDateString(value)
  if (parts === undefined) throw new RangeError(`日期格式必須是 YYYY-MM-DD：${value}`)
  return parts
}

function formatUtcDate(date: Date): DateString {
  const year = String(date.getUTCFullYear()).padStart(4, '0')
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
