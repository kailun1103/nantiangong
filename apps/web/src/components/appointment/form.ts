import { APPOINTMENT_LIMITS, APPOINTMENT_STEPS } from '../../data/appointment'
import { dateParts } from '../../lib/date'
import { formatDuration, isContiguous } from '../../lib/duration'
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
  /** 第一個（開始的）時段 */
  slotId: string
  /** 從 slotId 起連續預約的時段數（含 slotId）；只有可連續預約多個時段的服務（allowMultiSlot）會大於 1 */
  slotCount: number
  name: string
  phone: string
  lineId: string
  note: string
}

export type FieldKey = 'service' | 'date' | 'time' | 'name' | 'phone' | 'lineId' | 'note'
export type ContactKey = 'name' | 'phone' | 'lineId' | 'note'
export type Errors = Partial<Record<FieldKey, string>>

export const EMPTY_DRAFT: AppointmentDraft = {
  serviceId: '',
  date: '',
  slotId: '',
  slotCount: 1,
  name: '',
  phone: '',
  lineId: '',
  note: '',
}

/** 一筆預約最多連續占用的時段數，與 API（CreateAppointmentDto.slotCount）相同 */
export const MAX_SLOT_COUNT = 24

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

/*
 * 連續時段：一筆預約可以從一個時段開始，往後連續占用多個時段（只限 allowMultiSlot 的服務）。
 * 「連續」指同一個台北曆日、後一個時段的開始＝前一個時段的結束（以時間點比較），與 API 的規則相同。
 * 時段長度不一定是一小時，畫面上的長度一律以「第一個開始 ～ 最後一個結束」實際計算。
 */

/** 連續時段停止的原因：下一個時段已有人預約（full）／暫停受理、中間有空檔、已是當天最後一個、已達上限；起始時段不存在 */
export type RunEnd =
  | { reason: 'full' | 'closed'; slot: SlotOption }
  | { reason: 'gap' | 'last' | 'limit' | 'missing' }

export interface SlotRun {
  /** 從起始時段開始、連續且可預約的時段（第一個即起始時段）；起始時段不能預約時為空 */
  slots: SlotOption[]
  /** 為什麼不能再往後延 */
  end: RunEnd
}

/** 同一天、依開始時間（時間點）排序的時段 */
function slotsOnDate(slots: SlotOption[], date: string): SlotOption[] {
  return slots.filter((s) => s.date === date).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
}

/** 緊接在 previous 之後開始的時段（同一天）；同一時間有多個時段時優先取可預約的 */
function nextContiguous(day: SlotOption[], previous: SlotOption, taken: SlotOption[]): SlotOption | undefined {
  const candidates = day.filter((s) => !taken.includes(s) && isContiguous(previous.endsAt, s.startsAt))
  return candidates.find((s) => s.state === 'available') ?? candidates[0]
}

/**
 * 從 startId 開始，最多可以連續預約哪些時段，以及停在哪裡、為什麼。
 * 只算可預約（available）的時段；max 預設為 API 的上限 24。
 */
export function consecutiveRun(slots: SlotOption[], startId: string, max: number = MAX_SLOT_COUNT): SlotRun {
  const start = slots.find((s) => s.id === startId)
  if (!start) return { slots: [], end: { reason: 'missing' } }
  const day = slotsOnDate(slots, start.date)
  const run: SlotOption[] = []
  let current = start
  for (;;) {
    if (current.state !== 'available') return { slots: run, end: { reason: current.state, slot: current } }
    run.push(current)
    if (run.length >= Math.max(1, max)) return { slots: run, end: { reason: 'limit' } }
    const next = nextContiguous(day, current, run)
    if (!next) {
      const previousEnd = Date.parse(current.endsAt)
      const later = day.some((s) => !run.includes(s) && Date.parse(s.endsAt) > previousEnd)
      return { slots: run, end: { reason: later ? 'gap' : 'last' } }
    }
    current = next
  }
}

/**
 * 已選的整段時間（第一個時段起、共 slotCount 個緊接的時段），不論目前是否仍可預約；
 * 找不到起始時段或時段已不連續時為 undefined。用於確認步驟顯示。
 */
export function selectedRange(slots: SlotOption[], slotId: string, slotCount: number): SlotOption[] | undefined {
  const start = slots.find((s) => s.id === slotId)
  if (!start) return undefined
  const day = slotsOnDate(slots, start.date)
  const range = [start]
  let last = start
  while (range.length < slotCount) {
    const next = nextContiguous(day, last, range)
    if (!next) return undefined
    range.push(next)
    last = next
  }
  return range
}

/** 「要預約多久？」的選項：1 個時段起到可連續預約的最大數；文字為實際長度，例如「1 小時」「2 小時（到 12:00）」 */
export function durationOptions(run: SlotRun): { count: number; label: string }[] {
  const first = run.slots[0]
  if (!first) return []
  return run.slots.map((last, index) => {
    const duration = formatDuration(first.startsAt, last.endsAt)
    return { count: index + 1, label: index === 0 ? duration : `${duration}（到 ${last.end}）` }
  })
}

/** 說明最多可以連續預約多久，例如「從 15:00 開始，最多可以連續預約 2 小時（17:00 的時段已有人預約）」 */
export function runLimitText(run: SlotRun): string {
  const first = run.slots[0]
  const last = run.slots[run.slots.length - 1]
  if (!first || !last) return ''
  const reason = (() => {
    switch (run.end.reason) {
      case 'full':
        return `${run.end.slot.start} 的時段已有人預約`
      case 'closed':
        return `${run.end.slot.start} 的時段暫停受理`
      case 'gap':
        return `${last.end} 之後沒有接續的時段`
      case 'limit':
        return `一筆預約最多 ${MAX_SLOT_COUNT} 個時段`
      default:
        return '已是當天最後一個時段'
    }
  })()
  return `從 ${first.start} 開始，最多可以連續預約 ${formatDuration(first.startsAt, last.endsAt)}（${reason}）`
}

/** 所選時間的摘要，例如「12月11日（週五）15:00–17:00，共 2 小時」 */
export function rangeSummary(range: SlotOption[]): string {
  const first = range[0]
  const last = range[range.length - 1]
  if (!first || !last) return ''
  const { month, day, weekday } = dateParts(first.date)
  return `${month}月${day}日（週${weekday}）${first.start}–${last.end}，共 ${formatDuration(first.startsAt, last.endsAt)}`
}

/** 時段文字：一個時段「10:00–11:00」；連續多個時段加上總長度「10:00–13:00（共 3 小時）」 */
export function formatTimeSpan(span: { start: string; end: string; startsAt: string; endsAt: string }, slotCount: number): string {
  const range = `${span.start}–${span.end}`
  return slotCount > 1 ? `${range}（共 ${formatDuration(span.startsAt, span.endsAt)}）` : range
}

/** 整段時間（第一個時段的開始 ～ 最後一個時段的結束） */
export function spanOf(range: SlotOption[]): { start: string; end: string; startsAt: string; endsAt: string } | undefined {
  const first = range[0]
  const last = range[range.length - 1]
  if (!first || !last) return undefined
  return { start: first.start, end: last.end, startsAt: first.startsAt, endsAt: last.endsAt }
}

/** 所選的連續時段中途有時段不能預約時的說明 */
function brokenRangeMessage(run: SlotRun): string {
  const first = run.slots[0]
  const last = run.slots[run.slots.length - 1]
  const reach = first && last ? `，從 ${first.start} 開始最多只能預約到 ${last.end}` : ''
  switch (run.end.reason) {
    case 'full':
      return `您選的時間中，${run.end.slot.start}–${run.end.slot.end} 的時段剛剛被預約了${reach}，請重新選擇要預約多久`
    case 'closed':
      return `您選的時間中，${run.end.slot.start}–${run.end.slot.end} 的時段已暫停受理${reach}，請重新選擇要預約多久`
    default:
      return `您選的時間中，${last ? `${last.end} 之後` : '後面'}的時段已無法預約${reach}，請重新選擇要預約多久`
  }
}

/** 每個步驟要檢查的欄位，順序即錯誤時的聚焦順序 */
export const STEP_FIELDS: FieldKey[][] = [['service'], ['date', 'time'], ['name', 'phone', 'lineId', 'note'], []]

/** 欄位所在的步驟（後端回傳欄位錯誤時，帶使用者回到該步驟） */
export function stepOfField(key: FieldKey): number {
  const index = STEP_FIELDS.findIndex((fields) => fields.includes(key))
  return index === -1 ? STEPS.length - 1 : index
}

/**
 * 依目前可選的服務與時段檢查某一步；服務、時段的有效性以最新查詢結果判斷。
 * 連續多個時段時，整段時間的每個時段都必須仍可預約；allowMultiSlot 為 false（服務已不開放連續預約）時只能預約一個時段。
 */
export function validateStep(
  step: number,
  draft: AppointmentDraft,
  context: { services?: BookableService[]; slots?: SlotOption[]; allowMultiSlot?: boolean } = {},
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
      else if (slot.state === 'full') errors.time = '這個時段剛剛被預約了，請改選其他時段'
      else if (slot.state === 'closed') errors.time = '這個時段已暫停受理，請改選其他時段'
    }
    if (!errors.time && draft.slotId && draft.slotCount !== 1) {
      if (!Number.isInteger(draft.slotCount) || draft.slotCount < 1 || draft.slotCount > MAX_SLOT_COUNT) {
        errors.time = `請重新選擇要預約多久（一筆預約最多 ${MAX_SLOT_COUNT} 個時段）`
      } else if (context.allowMultiSlot === false) {
        errors.time = '這項服務目前每筆只能預約一個時段，請重新確認預約時段'
      } else if (context.slots) {
        const run = consecutiveRun(context.slots, draft.slotId, draft.slotCount)
        if (run.slots.length < draft.slotCount) errors.time = brokenRangeMessage(run)
      }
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
 * 依最新時段保留仍可預約的部分（日期不變）：
 * - 起始時段已不能預約（或不知道最新時段）：清除時段，長度回到 1；
 * - 起始時段仍可預約：保留；長度在整段仍可預約時保留，否則縮短到仍可連續預約的時段數。
 * 服務不開放連續預約（allowMultiSlot 為 false）時長度一律為 1。
 */
export function keepAvailableRange(
  selection: Pick<AppointmentDraft, 'slotId' | 'slotCount'>,
  slots: SlotOption[] | undefined,
  allowMultiSlot: boolean,
): Pick<AppointmentDraft, 'slotId' | 'slotCount'> {
  if (!slots || !selection.slotId) return { slotId: '', slotCount: 1 }
  const wanted = allowMultiSlot ? Math.min(Math.max(1, Math.floor(selection.slotCount) || 1), MAX_SLOT_COUNT) : 1
  const run = consecutiveRun(slots, selection.slotId, wanted)
  if (run.slots.length === 0) return { slotId: '', slotCount: 1 }
  return { slotId: selection.slotId, slotCount: run.slots.length }
}

/**
 * 換服務時保留仍相容的日期與時段：
 * - 已知新服務的時段清單時，所選時段仍可預約就保留（連續時段的長度依 keepAvailableRange 保留或縮短）；
 *   日期仍有可預約時段就保留日期；
 * - 尚未取得清單（不確定是否相容）時一律清除，避免帶著不相容的選擇往下走。
 */
export function reconcileSelection(
  selection: Pick<AppointmentDraft, 'date' | 'slotId' | 'slotCount'>,
  slots: SlotOption[] | undefined,
  allowMultiSlot = false,
): Pick<AppointmentDraft, 'date' | 'slotId' | 'slotCount'> {
  if (!slots) return { date: '', slotId: '', slotCount: 1 }
  const kept = keepAvailableRange(selection, slots, allowMultiSlot)
  const slot = slots.find((s) => s.id === kept.slotId)
  if (slot) return { date: slot.date, ...kept }
  const dateStillOpen = slots.some((s) => s.date === selection.date && s.state === 'available')
  return { date: dateStillOpen ? selection.date : '', slotId: '', slotCount: 1 }
}

/**
 * 送出的內容；欄位名稱對應 POST /appointments（CreateAppointmentDto），選填欄位空白時不送。
 * slotCount 只在大於 1 時送出（API 預設 1），單一時段的請求與加入連續時段功能前完全相同。
 */
export interface AppointmentPayload {
  serviceId: string
  slotId: string
  slotCount?: number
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
    ...(draft.slotCount > 1 ? { slotCount: draft.slotCount } : {}),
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

/** 內容指紋；含連續時段數，改了預約長度就是不同的申請，會換新 key */
export function payloadFingerprint(payload: AppointmentPayload): string {
  return JSON.stringify([
    payload.serviceId,
    payload.slotId,
    payload.slotCount ?? 1,
    payload.participantName,
    payload.phone,
    payload.lineId ?? '',
    payload.note ?? '',
  ])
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
  slotCount: 'time',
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
