import type { AdminSlotDetail, CreateSlotInput, UpdateSlotInput } from '../../../hooks/admin/booking/types'
import { textLength } from '../../../lib/textLength'
import { isValidTime } from './slotUtils'

/* 時段表單的值、檢查與送出內容（純函式） */

export interface SlotFormValues {
  /** 台北曆日 YYYY-MM-DD */
  date: string
  /** 台北時分 HH:mm */
  start: string
  end: string
  serviceIds: string[]
  /** 輸入框文字，送出前轉成整數 */
  capacity: string
  isOpen: boolean
  note: string
}

export type SlotFormField = 'date' | 'start' | 'end' | 'serviceIds' | 'capacity' | 'note'
export type SlotFormErrors = Partial<Record<SlotFormField, string>>

/** 與 API 的 SLOT_INTERNAL_NOTE_MAX、SLOT_CAPACITY_MAX 相同 */
export const SLOT_NOTE_MAX = 500
export const SLOT_CAPACITY_MAX = 99

export function emptySlotForm(date = ''): SlotFormValues {
  return { date, start: '', end: '', serviceIds: [], capacity: '1', isOpen: true, note: '' }
}

export function slotToForm(slot: AdminSlotDetail): SlotFormValues {
  return {
    date: slot.date,
    start: slot.startTime,
    end: slot.endTime,
    serviceIds: slot.services.map((s) => s.id),
    capacity: String(slot.capacity),
    isOpen: slot.isOpen,
    note: slot.internalNote ?? '',
  }
}

/** 移除服務會影響的有效預約（需先改期或取消才能移除） */
export function affectedByRemoval(slot: AdminSlotDetail | undefined, serviceIds: string[]): AdminSlotDetail['activeAppointments'] {
  if (!slot) return []
  return slot.activeAppointments.filter((a) => !serviceIds.includes(a.serviceId))
}

interface ValidateOptions {
  /** 編輯時：目前有效預約數，容量不能低於此數 */
  minCapacity?: number
  /** 編輯時的原時段（判斷移除服務的影響） */
  slot?: AdminSlotDetail
}

export function validateSlotForm(values: SlotFormValues, options: ValidateOptions = {}): SlotFormErrors {
  const errors: SlotFormErrors = {}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) errors.date = '請選擇日期'
  if (!isValidTime(values.start)) errors.start = '請填寫開始時間'
  if (!isValidTime(values.end)) errors.end = '請填寫結束時間'
  else if (isValidTime(values.start) && values.end <= values.start) errors.end = '結束時間必須晚於開始時間'
  if (values.serviceIds.length === 0) errors.serviceIds = '請至少選擇一項接受的服務'
  else {
    const affected = affectedByRemoval(options.slot, values.serviceIds)
    if (affected.length > 0) errors.serviceIds = `有 ${affected.length} 筆有效預約使用被移除的服務，請先改期或取消這些預約`
  }
  const capacity = Number(values.capacity)
  if (!/^\d+$/.test(values.capacity.trim()) || capacity < 1) errors.capacity = '名額至少為 1'
  else if (capacity > SLOT_CAPACITY_MAX) errors.capacity = `名額最多 ${SLOT_CAPACITY_MAX}`
  else if (options.minCapacity !== undefined && capacity < options.minCapacity) {
    errors.capacity = `目前有 ${options.minCapacity} 筆有效預約，名額不能低於 ${options.minCapacity}`
  }
  // 字數算法與 API 的 MaxLength 相同（emoji、罕用字算 1 字）；API 也是先去除前後空白再計算
  if (textLength(values.note.trim()) > SLOT_NOTE_MAX) errors.note = `內部說明請在 ${SLOT_NOTE_MAX} 字以內`
  return errors
}

/** 新增時段的送出內容 */
export function toCreateSlotInput(values: SlotFormValues): CreateSlotInput {
  return {
    date: values.date,
    startTime: values.start,
    endTime: values.end,
    serviceIds: values.serviceIds,
    capacity: Number(values.capacity),
    isOpen: values.isOpen,
    internalNote: values.note.trim() || null,
  }
}

/**
 * 編輯時段的送出內容：只送有變更的欄位。
 * 已有預約紀錄（timeLocked）的時段不送日期與起訖，避免後端拒絕整筆修改。
 */
export function toUpdateSlotInput(slot: AdminSlotDetail, values: SlotFormValues): UpdateSlotInput {
  const input: UpdateSlotInput = { expectedVersion: slot.version }
  if (!slot.timeLocked) {
    if (values.date !== slot.date) input.date = values.date
    if (values.start !== slot.startTime || values.end !== slot.endTime || values.date !== slot.date) {
      input.startTime = values.start
      input.endTime = values.end
    }
  }
  const capacity = Number(values.capacity)
  if (capacity !== slot.capacity) input.capacity = capacity
  if (values.isOpen !== slot.isOpen) input.isOpen = values.isOpen
  const current = slot.services.map((s) => s.id)
  const sameServices = current.length === values.serviceIds.length && current.every((id) => values.serviceIds.includes(id))
  if (!sameServices) input.serviceIds = values.serviceIds
  const note = values.note.trim()
  if (note !== (slot.internalNote ?? '')) input.internalNote = note || null
  return input
}

/** API 欄位錯誤對應到表單欄位 */
const API_FIELDS: Record<string, SlotFormField> = {
  date: 'date',
  startTime: 'start',
  endTime: 'end',
  startsAt: 'start',
  endsAt: 'end',
  serviceIds: 'serviceIds',
  capacity: 'capacity',
  internalNote: 'note',
}

export function mapSlotFieldErrors(fieldErrors: Record<string, string>): SlotFormErrors {
  const errors: SlotFormErrors = {}
  for (const [key, message] of Object.entries(fieldErrors)) {
    const field = API_FIELDS[key.split('.')[0]]
    if (field && !errors[field]) errors[field] = message
  }
  return errors
}
