import { addDays } from '../../../lib/date'
import type { AdminSlot } from '../../../hooks/admin/booking/types'

/*
 * 時段畫面的日期計算（純函式）。API 已提供台北曆日 date 與台北時分 startTime／endTime，
 * 畫面一律用這三個欄位，不在瀏覽器自行換算時區。
 */

const pad = (n: number) => String(n).padStart(2, '0')
const MONTH = /^(\d{4})-(\d{2})$/
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

/** YYYY-MM 是否有效 */
export function isMonth(value: string): boolean {
  const match = MONTH.exec(value)
  return Boolean(match && Number(match[2]) >= 1 && Number(match[2]) <= 12)
}

export function monthOf(isoDate: string): string {
  return isoDate.slice(0, 7)
}

export function shiftMonth(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number)
  const total = year * 12 + (m - 1) + delta
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`
}

/** 月曆格：從該月 1 日所在週的週日開始，到月底所在週的週六，每週 7 天 */
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`
  const firstWeekday = new Date(`${first}T00:00:00Z`).getUTCDay()
  const start = addDays(first, -firstWeekday)
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1)
  const lastWeekday = new Date(`${last}T00:00:00Z`).getUTCDay()
  const end = addDays(last, 6 - lastWeekday)
  const weeks: string[][] = []
  for (let day = start; day <= end; day = addDays(day, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)))
  }
  return weeks
}

export function formatMonth(month: string): string {
  const [year, m] = month.split('-').map(Number)
  return `${year} 年 ${m} 月`
}

export function isValidTime(value: string): boolean {
  return TIME.test(value)
}

type SlotDateSource = Pick<AdminSlot, 'date' | 'startTime'>

/** 依台北曆日分組，每天依開始時間排序 */
export function groupSlotsByDate<T extends SlotDateSource>(slots: T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  const sorted = [...slots].sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
  for (const slot of sorted) {
    groups.set(slot.date, [...(groups.get(slot.date) ?? []), slot])
  }
  return groups
}
