import { isContiguous } from '../../../lib/duration'
import type { AdminSlot, AppointmentDetail } from '../../../hooks/admin/booking/types'
import type { FieldErrors } from '../../../lib/api/errors'

/*
 * 改期時選時段的規則（純函式，與 API 的檢查一致）：
 * - 新的安排從「第一個時段」起連續占用 N 個時段：同一天、每個時段的開始＝前一個的結束、都接受所選服務。
 * - 服務沒有開啟「可連續預約多個時段」時 N 只能是 1。
 * - 這筆預約目前占用的時段（時間落在原本的開始 ～ 結束之間）：名額多算回本筆的 1 位，
 *   而且已關閉或已開始也可以繼續使用；其他時段必須開放、尚未開始、至少剩 1 位。
 * - 同服務、同第一個時段、同時段數等於沒有改變，不能送出。
 */

/** 一筆預約最多連續占用的時段數（與 API 相同） */
export const MAX_SLOT_COUNT = 24

export type RescheduleSlot = Pick<AdminSlot, 'id' | 'date' | 'startTime' | 'endTime' | 'startsAt' | 'endsAt' | 'isOpen' | 'remaining' | 'services'>

export interface RescheduleTarget {
  service: Pick<AppointmentDetail['service'], 'id'>
  slot: Pick<AppointmentDetail['slot'], 'id' | 'startsAt'>
  endSlot: Pick<AppointmentDetail['endSlot'], 'endsAt'>
  slotCount: number
}

export interface RescheduleChoice<T extends RescheduleSlot = AdminSlot> {
  slot: T
  /** 扣除本筆原占用後的剩餘名額 */
  remaining: number
  /** 這筆預約目前占用的時段 */
  held: boolean
  /** 從此時段起可以連續占用的時段（含此時段，依時間排序）；不能選時為空 */
  run: T[]
  /** 與目前安排完全相同的時段數（同服務、同第一個時段）；選了等於沒有改變，不能選 */
  currentCount: number | null
  /** 可以選的時段數（由小到大） */
  counts: number[]
  disabledReason: string | null
}

function acceptsService(slot: RescheduleSlot, serviceId: string): boolean {
  return slot.services.some((s) => s.id === serviceId)
}

/** 這筆預約目前占用的時段：時間落在原本第一個時段的開始 ～ 最後一個時段的結束之間 */
export function isHeldBy(slot: Pick<RescheduleSlot, 'startsAt' | 'endsAt'>, appointment: RescheduleTarget): boolean {
  const start = Date.parse(appointment.slot.startsAt)
  const end = Date.parse(appointment.endSlot.endsAt)
  return Date.parse(slot.startsAt) >= start && Date.parse(slot.endsAt) <= end
}

/** 時段在改期時的狀態：剩餘名額（已扣除本筆原占用）與不能使用的原因 */
export function slotAvailability(slot: RescheduleSlot, appointment: RescheduleTarget, now: number): { held: boolean; remaining: number; blockedReason: string | null } {
  const held = isHeldBy(slot, appointment)
  const remaining = slot.remaining + (held ? 1 : 0)
  let blockedReason: string | null = null
  if (!held && !slot.isOpen) blockedReason = '已關閉'
  else if (!held && Date.parse(slot.startsAt) <= now) blockedReason = '已開始'
  else if (remaining <= 0) blockedReason = '額滿'
  return { held, remaining, blockedReason }
}

/**
 * 從 first 起可以連續占用的時段（含 first）：同一天、時間緊接、接受此服務且可使用，最多 max 個。
 * first 本身不能使用時回傳空陣列。
 */
export function consecutiveRun<T extends RescheduleSlot>(
  slots: readonly T[],
  first: T,
  options: { serviceId: string; appointment: RescheduleTarget; now: number; max: number },
): T[] {
  const { serviceId, appointment, now, max } = options
  const usable = (slot: T) => acceptsService(slot, serviceId) && slotAvailability(slot, appointment, now).blockedReason === null
  if (max < 1 || !usable(first)) return []
  const sameDay = slots.filter((slot) => slot.date === first.date && slot.id !== first.id)
  const run = [first]
  while (run.length < max) {
    const previous = run[run.length - 1]
    const next = sameDay.find((slot) => isContiguous(previous.endsAt, slot.startsAt))
    if (!next || !usable(next)) break
    run.push(next)
  }
  return run
}

/**
 * 改期可選的第一個時段：接受此服務、尚未開始（本筆目前占用的時段例外），依時間排序。
 * 每個選項附上從這裡起可以連續占用的時段，以及可以選的時段數。
 */
export function buildRescheduleChoices<T extends RescheduleSlot>(
  slots: readonly T[],
  appointment: RescheduleTarget,
  options: { serviceId: string; allowMultiSlot: boolean; now: number },
): RescheduleChoice<T>[] {
  const { serviceId, allowMultiSlot, now } = options
  const max = maxSlotCount(appointment, { serviceId, allowMultiSlot })
  const accepting = slots.filter((slot) => acceptsService(slot, serviceId)).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
  return accepting
    .filter((slot) => isHeldBy(slot, appointment) || Date.parse(slot.startsAt) > now)
    .map((slot) => {
      const { held, remaining, blockedReason } = slotAvailability(slot, appointment, now)
      const run = blockedReason ? [] : consecutiveRun(accepting, slot, { serviceId, appointment, now, max })
      const currentCount = serviceId === appointment.service.id && slot.id === appointment.slot.id ? appointment.slotCount : null
      const counts = run.map((_, i) => i + 1).filter((count) => count !== currentCount)
      const disabledReason = blockedReason ?? (counts.length === 0 ? '目前的安排' : null)
      return { slot, remaining, held, run, currentCount, counts, disabledReason }
    })
}

/**
 * 改期最多可選幾個時段：服務允許連續預約時不限（以 API 上限為準）；
 * 服務沒開放時，維持原服務的預約可保持或縮短原本的長度，換服務則只能一個時段
 */
export function maxSlotCount(appointment: Pick<RescheduleTarget, 'service' | 'slotCount'>, options: { serviceId: string; allowMultiSlot: boolean }): number {
  if (options.allowMultiSlot) return MAX_SLOT_COUNT
  return options.serviceId === appointment.service.id ? Math.max(1, appointment.slotCount) : 1
}

/** 預設的時段數：仍可選時沿用原本的時段數，否則 1（1 也不能選時取第一個可選的） */
export function defaultSlotCount(choice: Pick<RescheduleChoice<RescheduleSlot>, 'counts'>, appointment: Pick<RescheduleTarget, 'slotCount'>): number {
  if (choice.counts.includes(appointment.slotCount)) return appointment.slotCount
  if (choice.counts.includes(1)) return 1
  return choice.counts[0] ?? 1
}

/** 選定的時段數：使用者選過且仍可選時用使用者的選擇，否則用預設值 */
export function resolveSlotCount(choice: Pick<RescheduleChoice<RescheduleSlot>, 'counts'>, appointment: Pick<RescheduleTarget, 'slotCount'>, chosen: number | null): number {
  return chosen !== null && choice.counts.includes(chosen) ? chosen : defaultSlotCount(choice, appointment)
}

/** API 欄位錯誤對應到改期表單：第一個時段與時段數的錯誤都顯示在「新的時段」 */
export function mapRescheduleFieldErrors(fieldErrors: FieldErrors): { slot?: string; reason?: string } {
  const mapped: { slot?: string; reason?: string } = {}
  const slot = fieldErrors.slotCount ?? fieldErrors.slotId ?? fieldErrors.serviceId
  if (slot) mapped.slot = slot
  if (fieldErrors.reason) mapped.reason = fieldErrors.reason
  return mapped
}
