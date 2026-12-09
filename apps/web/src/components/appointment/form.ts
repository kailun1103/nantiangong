import { APPOINTMENT_LIMITS, APPOINTMENT_STEPS } from '../../data/appointment'
import { isValidNormalizedPhone, normalizePhone } from '../../lib/phone'
import type { BookableService, SlotOption } from './api'

/*
 * 預約表單的資料與規則（純函式，方便測試）。
 * 資料只存在元件 state：不寫入 localStorage／sessionStorage／cookie，送出成功即清除。
 */

export interface AppointmentDraft {
  /** 預約服務 id（booking service），不是內容 slug */
  serviceId: string
  /** 台北曆日 YYYY-MM-DD */
  date: string
  slotId: string
  name: string
  phone: string
  lineId: string
  note: string
}

export type FieldKey = 'service' | 'date' | 'time' | 'name' | 'phone' | 'lineId' | 'note'
export type ContactKey = 'name' | 'phone' | 'lineId' | 'note'
export type Errors = Partial<Record<FieldKey, string>>

export const EMPTY_DRAFT: AppointmentDraft = { serviceId: '', date: '', slotId: '', name: '', phone: '', lineId: '', note: '' }

export const STEPS = APPOINTMENT_STEPS
export const LIMITS = APPOINTMENT_LIMITS

const SURROGATE_PAIR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g
const PRESENTATION_SEQUENCE = /[^︎️][︎️]/g

/**
 * 字數，算法與 API 的 MaxLength（validator 的 isLength）相同：
 * 以字元（code point）計，罕用字、emoji 等代理對算 1 字；接在字後的異體字選擇符（U+FE0E／U+FE0F）不另計。
 * 不用 String#length，否則罕用字會被算成 2 字，前端比後端嚴格。
 */
export function textLength(value: string): number {
  const pairs = value.match(SURROGATE_PAIR)?.length ?? 0
  const selectors = value.match(PRESENTATION_SEQUENCE)?.length ?? 0
  return value.length - pairs - selectors
}

/** 每個步驟要檢查的欄位，順序即錯誤時的聚焦順序 */
export const STEP_FIELDS: FieldKey[][] = [['service'], ['date', 'time'], ['name', 'phone', 'lineId', 'note'], []]

/** 欄位所在的步驟（後端回傳欄位錯誤時，帶使用者回到該步驟） */
export function stepOfField(key: FieldKey): number {
  const index = STEP_FIELDS.findIndex((fields) => fields.includes(key))
  return index === -1 ? STEPS.length - 1 : index
}

/** 依目前可選的服務與時段檢查某一步；服務、時段的有效性以最新查詢結果判斷 */
export function validateStep(
  step: number,
  draft: AppointmentDraft,
  context: { services?: BookableService[]; slots?: SlotOption[] } = {},
): Errors {
  const errors: Errors = {}
  if (step === 0) {
    if (!draft.serviceId) errors.service = '請選擇服務項目'
    else if (context.services && !context.services.some((s) => s.serviceId === draft.serviceId)) {
      errors.service = '這項服務目前暫停線上預約，請改選其他服務或聯繫本宮'
    }
  }
  if (step === 1) {
    if (!draft.date) errors.date = '請選擇預約日期'
    if (!draft.slotId) errors.time = draft.date ? '請選擇預約時段' : '選好日期後，請再選擇時段'
    else if (context.slots) {
      const slot = context.slots.find((s) => s.id === draft.slotId)
      if (!slot) errors.time = '這個時段已無法預約，請重新選擇'
      else if (slot.state === 'full') errors.time = '這個時段剛剛額滿，請改選其他時段'
      else if (slot.state === 'closed') errors.time = '這個時段已暫停受理，請改選其他時段'
    }
  }
  if (step === 2) {
    const name = draft.name.trim()
    if (!name) errors.name = '請填寫姓名'
    else if (textLength(name) > LIMITS.name) errors.name = `姓名請在 ${LIMITS.name} 字以內`
    if (!draft.phone.trim()) errors.phone = '請填寫聯絡電話'
    else if (!isValidNormalizedPhone(normalizePhone(draft.phone))) {
      errors.phone = '電話格式不正確，例如 0912-345-678 或 02-2345-6789'
    }
    if (textLength(draft.lineId.trim()) > LIMITS.lineId) errors.lineId = `LINE ID 請在 ${LIMITS.lineId} 字以內`
    if (textLength(draft.note.trim()) > LIMITS.note) errors.note = `備註請在 ${LIMITS.note} 字以內`
  }
  return errors
}

/** 找出第一個有錯誤的欄位（依步驟與欄位順序） */
export function firstErrorField(errors: Errors): FieldKey | undefined {
  return STEP_FIELDS.flat().find((key) => errors[key])
}

/**
 * 換服務時保留仍相容的日期與時段：
 * - 已知新服務的時段清單時，所選時段仍可預約就保留；日期仍有可預約時段就保留日期；
 * - 尚未取得清單（不確定是否相容）時一律清除，避免帶著不相容的選擇往下走。
 */
export function reconcileSelection(
  selection: Pick<AppointmentDraft, 'date' | 'slotId'>,
  slots: SlotOption[] | undefined,
): Pick<AppointmentDraft, 'date' | 'slotId'> {
  if (!slots) return { date: '', slotId: '' }
  const slot = slots.find((s) => s.id === selection.slotId && s.state === 'available')
  if (slot) return { date: slot.date, slotId: slot.id }
  const dateStillOpen = slots.some((s) => s.date === selection.date && s.state === 'available')
  return { date: dateStillOpen ? selection.date : '', slotId: '' }
}

/** 送出的內容；欄位名稱對應 POST /appointments（CreateAppointmentDto），選填欄位空白時不送 */
export interface AppointmentPayload {
  serviceId: string
  slotId: string
  participantName: string
  phone: string
  lineId?: string
  note?: string
}

export function toPayload(draft: AppointmentDraft): AppointmentPayload {
  const lineId = draft.lineId.trim()
  const note = draft.note.trim()
  return {
    serviceId: draft.serviceId,
    slotId: draft.slotId,
    participantName: draft.name.trim(),
    phone: normalizePhone(draft.phone),
    ...(lineId ? { lineId } : {}),
    ...(note ? { note } : {}),
  }
}

/** 同一次提交的防重 key；內容不變（網路重試）沿用，內容改變才換新 key */
export interface SubmissionKey {
  key: string
  fingerprint: string
}

export function payloadFingerprint(payload: AppointmentPayload): string {
  return JSON.stringify([payload.serviceId, payload.slotId, payload.participantName, payload.phone, payload.lineId ?? '', payload.note ?? ''])
}

export function nextSubmissionKey(
  previous: SubmissionKey | null,
  payload: AppointmentPayload,
  createKey: () => string,
): SubmissionKey {
  const fingerprint = payloadFingerprint(payload)
  if (previous && previous.fingerprint === fingerprint) return previous
  return { key: createKey(), fingerprint }
}

/** 對應 API 欄位錯誤的鍵（fieldErrors）到表單欄位 */
const API_FIELD_MAP: Record<string, FieldKey> = {
  serviceId: 'service',
  slotId: 'time',
  participantName: 'name',
  phone: 'phone',
  lineId: 'lineId',
  note: 'note',
}

export function mapApiFieldErrors(fieldErrors: Record<string, string>): Errors {
  const errors: Errors = {}
  for (const [field, message] of Object.entries(fieldErrors)) {
    const key = API_FIELD_MAP[field]
    if (key && !errors[key]) errors[key] = message
  }
  return errors
}

/** 把焦點移到出錯的欄位；radio 群組移到已選或第一個可選的選項 */
export function focusField(key: FieldKey) {
  const el = document.getElementById(`field-${key}`)
  if (!el) return
  if (el.tagName === 'FIELDSET') {
    const target =
      el.querySelector<HTMLInputElement>('input:checked') ??
      el.querySelector<HTMLInputElement>('input:not(:disabled)') ??
      el.querySelector<HTMLElement>('[tabindex="-1"]')
    target?.focus()
  } else {
    el.focus()
  }
  el.scrollIntoView({ block: 'center' })
}
