/*
 * 預約時間長度的共用工具（公開預約與後台共用）。
 * 一筆預約可以占一個或多個連續時段：時間為第一個時段的開始 ～ 最後一個時段的結束。
 */

const MINUTE_MS = 60 * 1000

/** 兩個 ISO 時間點之間相差的分鐘數（無效或倒序時為 0） */
export function minutesBetween(startsAt: string, endsAt: string): number {
  const diff = Date.parse(endsAt) - Date.parse(startsAt)
  return Number.isFinite(diff) && diff > 0 ? Math.round(diff / MINUTE_MS) : 0
}

/** 分鐘數 → 「1 小時」「1 小時 30 分」「45 分鐘」 */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} 分鐘`
  return rest === 0 ? `${hours} 小時` : `${hours} 小時 ${rest} 分`
}

/** 兩個 ISO 時間點之間的長度，例如「2 小時」 */
export function formatDuration(startsAt: string, endsAt: string): string {
  return formatMinutes(minutesBetween(startsAt, endsAt))
}

/** 後一個時段是否緊接在前一個時段之後（前者結束＝後者開始，以時間點比較，不受字串格式影響） */
export function isContiguous(previousEndsAt: string, nextStartsAt: string): boolean {
  const end = Date.parse(previousEndsAt)
  return Number.isFinite(end) && end === Date.parse(nextStartsAt)
}
