import { startOfToday, toISODate } from '../../lib/date'

/** 預約表單資料：只存在元件 state，不送出、不儲存 */
export interface AppointmentData {
  service: string
  date: string
  time: string
  name: string
  phone: string
  lineId: string
  note: string
}

export type FieldKey = keyof AppointmentData
export type Errors = Partial<Record<FieldKey, string>>

export const EMPTY_FORM: AppointmentData = { service: '', date: '', time: '', name: '', phone: '', lineId: '', note: '' }

export const STEPS = ['選擇服務', '日期時段', '聯絡資料', '確認資料'] as const

/** 每個步驟要檢查的欄位，順序即錯誤時的聚焦順序 */
export const STEP_FIELDS: FieldKey[][] = [['service'], ['date', 'time'], ['name', 'phone', 'lineId', 'note'], []]

export const LIMITS = { name: 30, lineId: 50, note: 300 }

/** 台灣手機或市話：去掉空白、連字號、括號後為 0 開頭的 9～10 碼 */
export function normalizePhone(value: string): string {
  return value.replace(/[\s\-()]/g, '').replace(/^\+886/, '0')
}

export function validateStep(step: number, d: AppointmentData): Errors {
  const e: Errors = {}
  if (step === 0) {
    if (!d.service) e.service = '請選擇服務項目'
  }
  if (step === 1) {
    if (!d.date) e.date = '請選擇預約日期'
    else if (d.date <= toISODate(startOfToday())) e.date = '請選擇明天以後的日期'
    if (!d.time) e.time = d.date ? '請選擇預約時段' : '選好日期後，請再選擇時段'
  }
  if (step === 2) {
    const name = d.name.trim()
    if (!name) e.name = '請填寫姓名'
    else if (name.length > LIMITS.name) e.name = `姓名請在 ${LIMITS.name} 字以內`
    if (!d.phone.trim()) e.phone = '請填寫聯絡電話'
    else if (!/^0\d{8,9}$/.test(normalizePhone(d.phone))) e.phone = '電話格式不正確，例如 0912-345-678 或 02-2345-6789'
    if (d.lineId.length > LIMITS.lineId) e.lineId = `LINE ID 請在 ${LIMITS.lineId} 字以內`
    if (d.note.length > LIMITS.note) e.note = `備註請在 ${LIMITS.note} 字以內`
  }
  return e
}

/** 把焦點移到出錯的欄位；radio 群組則移到第一個可選的選項 */
export function focusField(key: FieldKey) {
  const el = document.getElementById(`field-${key}`)
  if (!el) return
  if (el.tagName === 'FIELDSET') {
    const target = el.querySelector<HTMLInputElement>('input:checked') ?? el.querySelector<HTMLInputElement>('input:not(:disabled)')
    target?.focus()
  } else {
    el.focus()
  }
}
