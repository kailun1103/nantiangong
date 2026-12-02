const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

const pad = (n: number) => String(n).padStart(2, '0')

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function startOfToday(): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

export function addDays(d: Date, days: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + days)
  return r
}

/** 合併日期與時間；沒有時間時視為當天結束 */
export function combineDateTime(iso: string, time?: string): Date {
  const d = parseISODate(iso)
  if (time) {
    const [h, m] = time.split(':').map(Number)
    d.setHours(h, m, 0, 0)
  } else {
    d.setHours(23, 59, 59, 999)
  }
  return d
}

export function dateParts(iso: string) {
  const d = parseISODate(iso)
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: WEEKDAYS[d.getDay()] }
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
