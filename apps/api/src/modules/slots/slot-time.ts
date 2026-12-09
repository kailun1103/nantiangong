import { formatTaipeiDateTime, taipeiStartOfDay, toTaipeiDateString, type DateString } from '../../common/time/taipei-time'

// 時段的台北日期／時間換算。API 輸入用台北的日期＋HH:mm，資料庫存 timestamptz

const MINUTE_MS = 60 * 1000

export interface SlotClock {
  // 台北日期 YYYY-MM-DD（以開始時間為準）
  date: DateString
  // 台北時間 HH:mm
  startTime: string
  endTime: string
}

// 台北某日某時刻的 instant；time 為 HH:mm（已驗證）
export function taipeiInstant(date: DateString, time: string): Date {
  const [hours, minutes] = time.split(':').map(Number)
  return new Date(taipeiStartOfDay(date).getTime() + ((hours ?? 0) * 60 + (minutes ?? 0)) * MINUTE_MS)
}

export function toTaipeiClock(instant: Date): string {
  return formatTaipeiDateTime(instant).slice(11, 16)
}

export function toSlotClock(startsAt: Date, endsAt: Date): SlotClock {
  return { date: toTaipeiDateString(startsAt), startTime: toTaipeiClock(startsAt), endTime: toTaipeiClock(endsAt) }
}

// 由台北日期與起訖時間組出 [startsAt, endsAt)；結束不晚於開始時回 undefined
export function buildSlotRange(date: DateString, startTime: string, endTime: string): { startsAt: Date; endsAt: Date } | undefined {
  const startsAt = taipeiInstant(date, startTime)
  const endsAt = taipeiInstant(date, endTime)
  if (endsAt.getTime() <= startsAt.getTime()) return undefined
  return { startsAt, endsAt }
}

// 把時段平移到另一個台北日期，保留當日時刻與長度（複製時段用）
export function shiftToDate(startsAt: Date, endsAt: Date, targetDate: DateString): { startsAt: Date; endsAt: Date } {
  const sourceDayStart = taipeiStartOfDay(toTaipeiDateString(startsAt)).getTime()
  const offset = startsAt.getTime() - sourceDayStart
  const duration = endsAt.getTime() - startsAt.getTime()
  const newStart = new Date(taipeiStartOfDay(targetDate).getTime() + offset)
  return { startsAt: newStart, endsAt: new Date(newStart.getTime() + duration) }
}

export function formatSlotLabel(startsAt: Date, endsAt: Date): string {
  const clock = toSlotClock(startsAt, endsAt)
  return `${clock.date} ${clock.startTime}–${clock.endTime}`
}
