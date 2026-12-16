import { rangesOverlap, scheduleConflictMessage } from '../internal-schedules/internal-schedule-time'
import { formatSlotLabel } from './slot-time'

// 複製／批次建立時，逐項判斷能否建立（純函式，不碰資料庫）。
// 判斷順序：已開始 → 與既有時段重疊 → 與內部行程重疊 → 與本次較早接受的項目重疊

export interface PlanRange {
  startsAt: Date
  endsAt: Date
}

export interface ExistingSlotRange extends PlanRange {
  id: string
}

export interface ScheduleRangeRef extends PlanRange {
  id: string
  title: string
  allDay: boolean
}

// 本次已接受的項目：預覽時尚未建立（id 為 null），執行時為已建立的時段
export interface AcceptedRange extends PlanRange {
  id: string | null
}

export type PlanVerdict =
  | { status: 'OK'; conflictScheduleIds: string[] }
  | { status: 'INVALID' | 'CONFLICT'; message: string; conflictSlotIds: string[]; conflictScheduleIds: string[] }

export interface PlanContext {
  now: Date
  existing: readonly ExistingSlotRange[]
  schedules: readonly ScheduleRangeRef[]
  accepted: readonly AcceptedRange[]
  // 與本次其他項目重疊時的訊息（複製、批次建立各自的用語）
  siblingMessage: string
}

export const PAST_MESSAGE = '時間已過，不能建立'
export const END_BEFORE_START_MESSAGE = '結束時間必須晚於開始時間'

export function slotOverlapMessage(slots: readonly PlanRange[]): string {
  return `與既有時段重疊：${slots.map((slot) => formatSlotLabel(slot.startsAt, slot.endsAt)).join('、')}`
}

export function judgePlannedRange(range: PlanRange, context: PlanContext): PlanVerdict {
  if (range.startsAt.getTime() <= context.now.getTime()) {
    return { status: 'INVALID', message: PAST_MESSAGE, conflictSlotIds: [], conflictScheduleIds: [] }
  }
  const schedules = context.schedules.filter((schedule) => rangesOverlap(schedule, range))
  const conflictScheduleIds = schedules.map((schedule) => schedule.id)
  const slots = context.existing.filter((slot) => rangesOverlap(slot, range))
  if (slots.length > 0) {
    return { status: 'CONFLICT', message: slotOverlapMessage(slots), conflictSlotIds: slots.map((slot) => slot.id), conflictScheduleIds }
  }
  if (schedules.length > 0) {
    return { status: 'CONFLICT', message: scheduleConflictMessage(schedules), conflictSlotIds: [], conflictScheduleIds }
  }
  const siblings = context.accepted.filter((accepted) => rangesOverlap(accepted, range))
  if (siblings.length > 0) {
    return {
      status: 'CONFLICT',
      message: context.siblingMessage,
      // 執行時重疊的同批時段已建立，附上編號；預覽時尚未建立，沒有編號
      conflictSlotIds: siblings.flatMap((sibling) => (sibling.id === null ? [] : [sibling.id])),
      conflictScheduleIds,
    }
  }
  return { status: 'OK', conflictScheduleIds }
}
