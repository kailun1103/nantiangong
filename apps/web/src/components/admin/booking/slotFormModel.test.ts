import { describe, expect, it } from 'vitest'
import type { AdminSlotDetail } from '../../../hooks/admin/booking/types'
import {
  SLOT_NOTE_MAX,
  affectedByRemoval,
  emptySlotForm,
  mapSlotFieldErrors,
  slotToForm,
  toCreateSlotInput,
  toUpdateSlotInput,
  validateSlotForm,
} from './slotFormModel'

const slot: AdminSlotDetail = {
  id: 'slot-1',
  date: '2026-12-20',
  startTime: '10:00',
  endTime: '11:00',
  startsAt: '2026-12-20T02:00:00.000Z',
  endsAt: '2026-12-20T03:00:00.000Z',
  capacity: 3,
  isOpen: true,
  internalNote: null,
  version: 4,
  services: [
    { id: 'a', code: 'bu-yun', name: '補運祭改' },
    { id: 'b', code: 'ming-pan', name: '命盤論事' },
  ],
  activeCount: 2,
  remaining: 1,
  appointmentCount: 2,
  timeLocked: true,
  deletable: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  updatedBy: null,
  activeAppointments: [
    { id: 'p1', reference: 'A1', participantName: '王', serviceId: 'a', serviceName: '補運祭改', status: 'PENDING', startTime: '10:00', endTime: '11:00', slotCount: 1 },
    { id: 'p2', reference: 'A2', participantName: '李', serviceId: 'b', serviceName: '命盤論事', status: 'CONFIRMED', startTime: '09:00', endTime: '11:00', slotCount: 2 },
  ],
}

const valid = { ...emptySlotForm('2026-12-20'), start: '10:00', end: '11:00', serviceIds: ['a', 'b'], capacity: '3' }

describe('validateSlotForm', () => {
  it('預設名額 1、開放', () => {
    expect(emptySlotForm()).toMatchObject({ capacity: '1', isOpen: true })
  })

  it('結束必須晚於開始，名額為 1–99 的整數，至少一項服務', () => {
    expect(validateSlotForm({ ...valid, end: '10:00' }).end).toContain('晚於')
    expect(validateSlotForm({ ...valid, capacity: '0' }).capacity).toBeDefined()
    expect(validateSlotForm({ ...valid, capacity: '1.5' }).capacity).toBeDefined()
    expect(validateSlotForm({ ...valid, capacity: '100' }).capacity).toContain('99')
    expect(validateSlotForm({ ...valid, serviceIds: [] }).serviceIds).toBeDefined()
    expect(validateSlotForm(valid)).toEqual({})
  })

  it('日期、開始與結束時間必須是有效格式；內部說明有字數上限', () => {
    const errors = validateSlotForm({ ...valid, date: '', start: '9:00', end: '25:00', note: 'x'.repeat(SLOT_NOTE_MAX + 1) })
    expect(errors).toMatchObject({ date: '請選擇日期', start: '請填寫開始時間', end: '請填寫結束時間' })
    expect(errors.note).toContain(String(SLOT_NOTE_MAX))
    expect(validateSlotForm({ ...valid, note: `  ${'x'.repeat(SLOT_NOTE_MAX)}  ` })).toEqual({})
  })

  it('內部說明的字數算法與後端相同：emoji、罕用字算 1 字，❤️ 這類帶選擇符的也算 1 字', () => {
    // 後端（MaxLength）剛好接受 500 字，前端也要接受
    expect(validateSlotForm({ ...valid, note: '😀'.repeat(SLOT_NOTE_MAX) })).toEqual({})
    expect(validateSlotForm({ ...valid, note: '𡘙'.repeat(SLOT_NOTE_MAX) })).toEqual({})
    expect(validateSlotForm({ ...valid, note: '❤️'.repeat(SLOT_NOTE_MAX) })).toEqual({})
    // 超過一字就擋
    expect(validateSlotForm({ ...valid, note: '😀'.repeat(SLOT_NOTE_MAX + 1) }).note).toContain(String(SLOT_NOTE_MAX))
    expect(validateSlotForm({ ...valid, note: '❤️'.repeat(SLOT_NOTE_MAX + 1) }).note).toContain(String(SLOT_NOTE_MAX))
  })

  it('名額不能低於目前有效預約數', () => {
    expect(validateSlotForm({ ...valid, capacity: '1' }, { minCapacity: 2 }).capacity).toContain('2')
    expect(validateSlotForm({ ...valid, capacity: '2' }, { minCapacity: 2 })).toEqual({})
  })

  it('移除有有效預約的服務時阻擋並列出影響', () => {
    expect(affectedByRemoval(slot, ['a']).map((a) => a.reference)).toEqual(['A2'])
    expect(validateSlotForm({ ...valid, serviceIds: ['a'] }, { slot }).serviceIds).toContain('1 筆')
  })
})

describe('送出內容', () => {
  it('新增：時分照填、名額轉數字、說明去空白，空說明送 null', () => {
    expect(toCreateSlotInput({ ...valid, note: '  說明 ' })).toEqual({
      date: '2026-12-20',
      startTime: '10:00',
      endTime: '11:00',
      serviceIds: ['a', 'b'],
      capacity: 3,
      isOpen: true,
      internalNote: '說明',
    })
    expect(toCreateSlotInput(valid).internalNote).toBeNull()
  })

  it('編輯：只送有變更的欄位，時間鎖定時不送起訖', () => {
    const form = slotToForm(slot)
    expect(toUpdateSlotInput(slot, form)).toEqual({ expectedVersion: 4 })
    expect(toUpdateSlotInput(slot, { ...form, start: '09:00', capacity: '5', isOpen: false })).toEqual({
      expectedVersion: 4,
      capacity: 5,
      isOpen: false,
    })
    const unlocked = { ...slot, timeLocked: false }
    expect(toUpdateSlotInput(unlocked, { ...form, end: '11:30', serviceIds: ['b', 'a'], note: '備註' })).toEqual({
      expectedVersion: 4,
      startTime: '10:00',
      endTime: '11:30',
      internalNote: '備註',
    })
  })

  it('編輯：未鎖定時改日期會一起送出日期與起訖；服務組合改變才送服務；清空說明送 null', () => {
    const unlocked = { ...slot, timeLocked: false, internalNote: '舊說明' }
    const form = slotToForm(unlocked)
    expect(toUpdateSlotInput(unlocked, { ...form, date: '2026-12-21' })).toEqual({
      expectedVersion: 4,
      date: '2026-12-21',
      startTime: '10:00',
      endTime: '11:00',
    })
    expect(toUpdateSlotInput(unlocked, { ...form, serviceIds: ['a'], note: '  ' })).toEqual({
      expectedVersion: 4,
      serviceIds: ['a'],
      internalNote: null,
    })
  })

  it('API 欄位錯誤對應到表單欄位', () => {
    expect(mapSlotFieldErrors({ endTime: '結束時間錯誤', 'serviceIds.0': '服務不存在', internalNote: '太長' })).toEqual({
      end: '結束時間錯誤',
      serviceIds: '服務不存在',
      note: '太長',
    })
  })
})
