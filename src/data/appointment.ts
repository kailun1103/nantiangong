import { addDays, dateParts, startOfToday, toISODate } from '../lib/date'

/* 線上預約「示範」用的日期與時段，非實際可預約時間 */

export interface DemoDate {
  iso: string
  month: number
  day: number
  weekday: string
  available: boolean
}

export interface DemoSlot {
  time: string
  available: boolean
}

const DEMO_TIMES = ['09:30', '11:00', '14:00', '15:30', '19:00']

/** 從明天開始的日期，今天以前的日期不會出現 */
export function getDemoDates(count = 21): DemoDate[] {
  const base = startOfToday()
  return Array.from({ length: count }, (_, i) => {
    const iso = toISODate(addDays(base, i + 1))
    const { month, day, weekday } = dateParts(iso)
    return { iso, month, day, weekday, available: (day + month) % 5 !== 0 }
  })
}

export function getDemoSlots(iso: string): DemoSlot[] {
  const seed = Number(iso.replaceAll('-', ''))
  return DEMO_TIMES.map((time, i) => ({ time, available: (seed + i * 3) % 4 !== 0 }))
}
