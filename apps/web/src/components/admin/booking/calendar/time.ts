/*
 * 時段行事曆的時間計算（純函式）。時間一律是台北時間 HH:mm（24 小時制），日期是 YYYY-MM-DD。
 * 日期加減、月曆格請用 lib/date 與 ../slotUtils。
 */

export interface ClockRange {
  startTime: string
  endTime: string
}

/** 一天最後可選的時間（下拉選單到 23:55） */
export const LAST_MINUTE = 23 * 60 + 55
/** 時間選單的間隔（分鐘） */
export const CLOCK_STEP = 5
/** 快速排一天的每段長度選項（分鐘） */
export const SEGMENT_LENGTHS = [15, 20, 30, 40, 45, 50, 60, 90, 120] as const

const pad = (n: number) => String(n).padStart(2, '0')

export function toMin(clock: string): number {
  const [h, m] = clock.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

export function fromMin(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
}

/** [aStart, aEnd) 與 [bStart, bEnd) 是否重疊（前後相接不算） */
export function overlaps(a: ClockRange, b: ClockRange): boolean {
  return a.startTime < b.endTime && a.endTime > b.startTime
}

/** 長度文字：1 小時、1 小時 30 分、45 分鐘 */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h && m) return `${h} 小時 ${m} 分`
  return h ? `${h} 小時` : `${m} 分鐘`
}

/** 下拉選單用的短長度文字：1 小時、1時30分、45 分 */
export function formatDurationShort(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h && m) return `${h}時${m}分`
  return h ? `${h} 小時` : `${m} 分`
}

/**
 * 時間選單的選項。after 有值時只列出之後的時間，並在文字後面加上長度，例如「10:30（1時30分）」。
 */
export function clockOptions(after?: string): Array<{ value: string; label: string }> {
  const a = after ? toMin(after) : null
  const out: Array<{ value: string; label: string }> = []
  for (let m = 0; m <= LAST_MINUTE; m += CLOCK_STEP) {
    if (a !== null && m <= a) continue
    const value = fromMin(m)
    out.push({ value, label: a === null ? value : `${value}（${formatDurationShort(m - a)}）` })
  }
  return out
}

/** 開始時間改變時，結束時間跟著移動以保持原本長度；超過一天的最後時間時回傳 '' */
export function shiftEnd(prev: ClockRange, nextStart: string): string {
  if (!prev.startTime || !prev.endTime || prev.endTime <= prev.startTime) return ''
  const length = toMin(prev.endTime) - toMin(prev.startTime)
  const end = toMin(nextStart) + length
  return end <= LAST_MINUTE ? fromMin(end) : ''
}

/**
 * 從 startTime 開始往後找第一個放得下 length 分鐘、且不碰到 busy 的空檔。
 * busy 是這天已有的時段與內部行程（整天行程傳 { startTime: '00:00', endTime: '24:00' }）。找不到回傳 null。
 */
export function nextGap(busy: readonly ClockRange[], startTime: string, length: number): ClockRange | null {
  let t = toMin(startTime)
  for (let guard = 0; guard < 200; guard++) {
    if (t + length > LAST_MINUTE) return null
    const candidate = { startTime: fromMin(t), endTime: fromMin(t + length) }
    const hit = busy.find((range) => overlaps(candidate, range))
    if (!hit) return candidate
    t = Math.max(t + CLOCK_STEP, toMin(hit.endTime))
  }
  return null
}

/**
 * 在日曆空白處點一下時建議的新時段：從點的位置開始（若點在既有時段內就從它結束開始），
 * 長度沿用前一段（沒有前一段就用下一段，都沒有則 60 分鐘），且不超過下一段的開始。
 */
export function suggestTimes(slots: readonly ClockRange[], startTime: string): ClockRange {
  const sorted = [...slots].sort((a, b) => a.startTime.localeCompare(b.startTime))
  let start = toMin(startTime)
  for (const s of sorted) if (toMin(s.startTime) <= start && start < toMin(s.endTime)) start = toMin(s.endTime)
  const prev = sorted.filter((s) => toMin(s.endTime) <= start).pop()
  const next = sorted.find((s) => toMin(s.startTime) >= start)
  const length = prev
    ? toMin(prev.endTime) - toMin(prev.startTime)
    : next
      ? toMin(next.endTime) - toMin(next.startTime)
      : 60
  start = Math.min(start, LAST_MINUTE - CLOCK_STEP)
  let end = Math.min(start + length, LAST_MINUTE)
  if (next && end > toMin(next.startTime)) end = toMin(next.startTime)
  if (end <= start) end = Math.min(start + 30, LAST_MINUTE)
  return { startTime: fromMin(start), endTime: fromMin(end) }
}

export interface BatchPlanInput {
  /** 開始 */
  from: string
  /** 結束 */
  to: string
  /** 每段長度（分鐘） */
  length: number
  /** 中間休息；不需要時傳 null */
  rest: ClockRange | null
}

/** 快速排一天：從 from 到 to 每 length 分鐘一段，跳過休息時間。設定不完整時回傳空陣列 */
export function batchPlan({ from, to, length, rest }: BatchPlanInput): ClockRange[] {
  if (!from || !to || to <= from || !Number.isInteger(length) || length <= 0) return []
  const end = toMin(to)
  const validRest = rest && rest.startTime && rest.endTime && rest.endTime > rest.startTime ? rest : null
  const restStart = validRest ? toMin(validRest.startTime) : null
  const restEnd = validRest ? toMin(validRest.endTime) : null
  const out: ClockRange[] = []
  let t = toMin(from)
  for (let guard = 0; t + length <= end && guard < 300; guard++) {
    if (restStart !== null && restEnd !== null && t < restEnd && t + length > restStart) {
      t = restEnd
      continue
    }
    out.push({ startTime: fromMin(t), endTime: fromMin(t + length) })
    t += length
  }
  return out
}
