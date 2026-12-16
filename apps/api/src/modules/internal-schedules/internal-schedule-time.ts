import { taipeiDayRange, toTaipeiDateString, type DateString } from '../../common/time/taipei-time'
import { buildSlotRange, toTaipeiClock } from '../slots/slot-time'

// 內部行程的台北日期／時間換算與顯示文字（純函式，不碰資料庫）

export interface ScheduleRange {
  startsAt: Date
  endsAt: Date
}

export interface ScheduleTiming {
  allDay: boolean
  startsAt: Date
  endsAt: Date
}

export interface ScheduleClock {
  // 台北日期 YYYY-MM-DD（以開始時間為準）
  date: DateString
  // 台北時間 HH:mm；整天時為 null
  startTime: string | null
  endTime: string | null
}

export type ScheduleRangeResult =
  | { ok: true; range: ScheduleRange }
  | { ok: false; fieldErrors: { startTime?: string[]; endTime?: string[] } }

export const SCHEDULE_START_REQUIRED = '請選擇開始時間'
export const SCHEDULE_END_REQUIRED = '請選擇結束時間'
export const SCHEDULE_END_AFTER_START = '結束時間必須晚於開始時間'
export const ALL_DAY_LABEL = '整天'

// 整天：台北當日 00:00 到次日 00:00；指定時間：同一天的 [開始, 結束)，兩個時間都必填且結束晚於開始。
// 選填欄位送 null 會通過 @IsOptional，因此 null 與未送出同樣視為沒有時間
export function buildScheduleRange(
  date: DateString,
  allDay: boolean,
  startTime: string | null | undefined,
  endTime: string | null | undefined,
): ScheduleRangeResult {
  if (allDay) {
    const day = taipeiDayRange(date)
    return { ok: true, range: { startsAt: day.start, endsAt: day.end } }
  }
  if (startTime === undefined || startTime === null || endTime === undefined || endTime === null) {
    return {
      ok: false,
      fieldErrors: {
        ...(startTime === undefined || startTime === null ? { startTime: [SCHEDULE_START_REQUIRED] } : {}),
        ...(endTime === undefined || endTime === null ? { endTime: [SCHEDULE_END_REQUIRED] } : {}),
      },
    }
  }
  const range = buildSlotRange(date, startTime, endTime)
  if (range === undefined) return { ok: false, fieldErrors: { endTime: [SCHEDULE_END_AFTER_START] } }
  return { ok: true, range }
}

export function toScheduleClock(schedule: ScheduleTiming): ScheduleClock {
  const date = toTaipeiDateString(schedule.startsAt)
  if (schedule.allDay) return { date, startTime: null, endTime: null }
  return { date, startTime: toTaipeiClock(schedule.startsAt), endTime: toTaipeiClock(schedule.endsAt) }
}

// 例：「法會準備 09:00–12:00」、「大掃除 整天」
export function formatScheduleLabel(schedule: ScheduleTiming & { title: string }): string {
  const clock = toScheduleClock(schedule)
  const time = clock.startTime === null || clock.endTime === null ? ALL_DAY_LABEL : `${clock.startTime}–${clock.endTime}`
  return `${schedule.title} ${time}`
}

export function formatScheduleLabels(schedules: ReadonlyArray<ScheduleTiming & { title: string }>): string {
  return schedules.map((schedule) => formatScheduleLabel(schedule)).join('、')
}

// [start, end) 重疊判斷；前後相接不算重疊
export function rangesOverlap(a: ScheduleRange, b: ScheduleRange): boolean {
  return a.startsAt.getTime() < b.endsAt.getTime() && b.startsAt.getTime() < a.endsAt.getTime()
}

// 時段被內部行程擋住時的訊息（建立／修改時段）
export function slotBlockedMessage(schedules: ReadonlyArray<ScheduleTiming & { title: string }>): string {
  return `這段時間有內部行程：${formatScheduleLabels(schedules)}`
}

// 複製／批次建立的單一項目被內部行程擋住時的訊息
export function scheduleConflictMessage(schedules: ReadonlyArray<ScheduleTiming & { title: string }>): string {
  return `與內部行程重疊：${formatScheduleLabels(schedules)}`
}
