import { dateParts, taipeiParts, toInstant } from '../../../lib/date'

/*
 * 後台顯示用的台北時間格式。API 傳回 ISO 時間（UTC），畫面一律換成台北時間；
 * 只有日期的欄位（例如時段日期 YYYY-MM-DD）是曆日，用 formatCalendarDay，不做時區換算。
 */

const pad = (n: number) => String(n).padStart(2, '0')

/** 曆日（YYYY-MM-DD）→ 2026/12/08（二） */
export function formatCalendarDay(iso: string): string {
  const { year, month, day, weekday } = dateParts(iso)
  return `${year}/${pad(month)}/${pad(day)}（${weekday}）`
}

/** 時間點 → 台北日期：2026/12/08（二） */
export function formatAdminDate(value: Date | string): string {
  return formatCalendarDay(taipeiParts(toInstant(value)).date)
}

/** 時間點 → 台北日期時間：2026/12/08（二）14:05 */
export function formatAdminDateTime(value: Date | string): string {
  const { date, hour, minute } = taipeiParts(toInstant(value))
  return `${formatCalendarDay(date)}${pad(hour)}:${pad(minute)}`
}

/** 時間點 → 台北時分：14:05 */
export function formatAdminTime(value: Date | string): string {
  const { hour, minute } = taipeiParts(toInstant(value))
  return `${pad(hour)}:${pad(minute)}`
}

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * 等待時間（例如預約送出後多久尚未處理）：
 * 不到 1 分鐘「剛剛」、1 小時內「N 分鐘」、1 天內「N 小時 M 分鐘」、以上「N 天 M 小時」。
 */
export function formatWaitingTime(since: Date | string, now: Date = new Date()): string {
  const elapsed = Math.max(0, now.getTime() - toInstant(since).getTime())
  if (elapsed < MINUTE) return '剛剛'
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} 分鐘`
  if (elapsed < DAY) {
    const hours = Math.floor(elapsed / HOUR)
    const minutes = Math.floor((elapsed % HOUR) / MINUTE)
    return minutes ? `${hours} 小時 ${minutes} 分鐘` : `${hours} 小時`
  }
  const days = Math.floor(elapsed / DAY)
  const hours = Math.floor((elapsed % DAY) / HOUR)
  return hours ? `${days} 天 ${hours} 小時` : `${days} 天`
}
