import { describe, expect, it } from 'vitest'
import {
  appointmentTimeParts,
  formatAppointmentTime,
  formatClockRange,
  formatSlotRef,
  formatSlotTime,
  isActiveStatus,
  logTimeChange,
} from './labels'

/** 台北時間 HH:mm（UTC+8）的時段參照 */
function ref(id: string, date: string, startTime: string, endTime: string) {
  const iso = (time: string) => new Date(`${date}T${time}:00+08:00`).toISOString()
  return { id, date, startTime, endTime, startsAt: iso(startTime), endsAt: iso(endTime) }
}

const s10 = ref('s10', '2026-12-11', '10:00', '11:00')
const s11 = ref('s11', '2026-12-11', '11:00', '12:00')
const s12 = ref('s12', '2026-12-11', '12:00', '13:00')

describe('formatAppointmentTime（測試環境在洛杉磯時區，仍以台北曆日與時分顯示）', () => {
  it('只占一個時段：與原本的時段格式相同，不加長度', () => {
    expect(formatAppointmentTime({ slot: s10, endSlot: s10, slotCount: 1 })).toBe('2026/12/11（五）10:00–11:00')
    expect(formatAppointmentTime({ slot: s10, endSlot: null })).toBe('2026/12/11（五）10:00–11:00')
  })

  it('連續多個時段：第一個時段開始 ～ 最後一個時段結束，加上總長度', () => {
    expect(formatAppointmentTime({ slot: s10, endSlot: s12, slotCount: 3 })).toBe('2026/12/11（五）10:00–13:00（3 小時）')
    expect(formatAppointmentTime({ slot: s10, endSlot: s12, slotCount: 3 }, { withDate: false })).toBe('10:00–13:00（3 小時）')
  })

  it('長度以實際起訖時間計算，時段不一定剛好一小時', () => {
    const a = ref('a', '2026-12-11', '09:00', '09:45')
    const b = ref('b', '2026-12-11', '09:45', '10:30')
    expect(formatAppointmentTime({ slot: a, endSlot: b, slotCount: 2 })).toBe('2026/12/11（五）09:00–10:30（1 小時 30 分）')
  })

  it('沒有時段數（操作紀錄）時，以第一個與最後一個時段是否不同判斷', () => {
    expect(appointmentTimeParts({ slot: s10, endSlot: s11 }).duration).toBe('2 小時')
    expect(appointmentTimeParts({ slot: s10, endSlot: s10 }).duration).toBeNull()
  })
})

describe('formatClockRange（時段詳細頁的占用預約）', () => {
  it('只占一個時段不加長度；多個時段加上長度', () => {
    expect(formatClockRange('10:00', '11:00', 1)).toBe('10:00–11:00')
    expect(formatClockRange('09:00', '12:00', 3)).toBe('09:00–12:00（3 小時）')
    expect(formatClockRange('09:00', '10:30', 2)).toBe('09:00–10:30（1 小時 30 分）')
  })

  it('結束早於開始時視為跨過午夜；格式不正確時不加長度', () => {
    expect(formatClockRange('23:00', '01:00', 2)).toBe('23:00–01:00（2 小時）')
    expect(formatClockRange('9:00', '11:00', 2)).toBe('9:00–11:00')
  })
})

describe('logTimeChange（操作紀錄的時間）', () => {
  const empty = { fromSlot: null, fromEndSlot: null, toSlot: null, toEndSlot: null }

  it('民眾申請：顯示申請的整段時間', () => {
    const change = logTimeChange({ ...empty, action: 'CREATED', toSlot: s10, toEndSlot: s12 })
    expect(change?.from).toBeNull()
    expect(change && formatAppointmentTime(change.to)).toBe('2026/12/11（五）10:00–13:00（3 小時）')
  })

  it('改期：第一個時段相同但時段數不同，也算時間有變', () => {
    const change = logTimeChange({ action: 'RESCHEDULED', fromSlot: s10, fromEndSlot: s10, toSlot: s10, toEndSlot: s12 })
    expect(change?.from && formatAppointmentTime(change.from)).toBe('2026/12/11（五）10:00–11:00')
    expect(change && formatAppointmentTime(change.to)).toBe('2026/12/11（五）10:00–13:00（3 小時）')
  })

  it('改期只換服務（時間相同）或沒有時段資料時不顯示時間', () => {
    expect(logTimeChange({ action: 'RESCHEDULED', fromSlot: s10, fromEndSlot: s11, toSlot: s10, toEndSlot: s11 })).toBeNull()
    expect(logTimeChange({ ...empty, action: 'STATUS_CHANGED' })).toBeNull()
  })

  it('舊紀錄沒有最後一個時段時，以第一個時段代替', () => {
    const change = logTimeChange({ action: 'RESCHEDULED', fromSlot: s10, fromEndSlot: null, toSlot: s11, toEndSlot: null })
    expect(change?.from && formatAppointmentTime(change.from)).toBe('2026/12/11（五）10:00–11:00')
    expect(change && formatAppointmentTime(change.to)).toBe('2026/12/11（五）11:00–12:00')
  })
})

describe('占用名額的狀態', () => {
  it('只有待確認與已確認的預約占用名額；完成、取消、不受理都釋出名額', () => {
    expect(isActiveStatus('PENDING')).toBe(true)
    expect(isActiveStatus('CONFIRMED')).toBe(true)
    expect(isActiveStatus('COMPLETED')).toBe(false)
    expect(isActiveStatus('CANCELLED')).toBe(false)
    expect(isActiveStatus('REJECTED')).toBe(false)
  })
})

describe('時段文字（測試環境在洛杉磯時區，仍以台北時間顯示）', () => {
  it('formatSlotTime：由 API 的時間點換成台北日期與起訖時分', () => {
    expect(formatSlotTime(s10.startsAt, s10.endsAt)).toBe('2026/12/11（五）10:00–11:00')
  })

  it('formatSlotRef：直接使用 API 的台北曆日與時分', () => {
    expect(formatSlotRef({ date: '2026-12-11', startTime: '10:00', endTime: '11:00' })).toBe('2026/12/11（五）10:00–11:00')
  })
})
