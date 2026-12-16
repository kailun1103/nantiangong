/*
 * 月曆與列表共用的文字：每天的時段摘要、每段的剩餘名額、日期寫法。
 * 剩餘名額只算開放中的時段；關閉的時段不收新申請，不算進「剩幾位」。
 */

import { dateParts } from '../../../../lib/date'
import type { AdminSlot } from '../../../../hooks/admin/booking/types'

/** open：還有名額；full：開放但已滿；closed：關閉（或當天全部關閉） */
export type RemainTone = 'open' | 'full' | 'closed'

type RemainSource = Pick<AdminSlot, 'isOpen' | 'remaining'>

export interface DaySummary {
  /** 時段數 */
  count: number
  /** 其中關閉的段數 */
  closed: number
  /** 開放時段的剩餘名額合計 */
  remaining: number
  tone: RemainTone
}

/** 這天的時段摘要；沒有時段回傳 null */
export function daySummary(slots: readonly RemainSource[]): DaySummary | null {
  if (slots.length === 0) return null
  const open = slots.filter((slot) => slot.isOpen)
  const remaining = open.reduce((sum, slot) => sum + Math.max(0, slot.remaining), 0)
  const tone: RemainTone = open.length === 0 ? 'closed' : remaining === 0 ? 'full' : 'open'
  return { count: slots.length, closed: slots.length - open.length, remaining, tone }
}

export function slotTone(slot: RemainSource): RemainTone {
  if (!slot.isOpen) return 'closed'
  return slot.remaining > 0 ? 'open' : 'full'
}

/** 剩餘名額文字：long「剩 3 位／已滿／關閉」，short（手機月曆）「剩3／滿／關閉」 */
export function remainLabel(tone: RemainTone, remaining: number, form: 'long' | 'short' = 'long'): string {
  if (tone === 'closed') return '關閉'
  if (tone === 'full') return form === 'long' ? '已滿' : '滿'
  return form === 'long' ? `剩 ${remaining} 位` : `剩${remaining}`
}

/** 剩餘名額的文字顏色：有名額用一般文字、已滿用紅色、關閉用灰色 */
export const TONE_TEXT: Record<RemainTone, string> = {
  open: 'text-ink',
  full: 'text-vermilion-deep',
  closed: 'text-ink-muted',
}

/** 12 月 17 日（四） */
export function formatMonthDay(iso: string): string {
  const { month, day, weekday } = dateParts(iso)
  return `${month} 月 ${day} 日（${weekday}）`
}

/** 12/4（五） */
export function formatShortDay(iso: string): string {
  const { month, day, weekday } = dateParts(iso)
  return `${month}/${day}（${weekday}）`
}
