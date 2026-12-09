import { describe, expect, it } from 'vitest'
import type { BookableService, SlotOption } from './api'
import {
  EMPTY_DRAFT,
  firstErrorField,
  mapApiFieldErrors,
  nextSubmissionKey,
  reconcileSelection,
  stepOfField,
  textLength,
  toPayload,
  validateStep,
  type AppointmentDraft,
} from './form'

const service: BookableService = {
  serviceId: 'svc-1',
  slug: 'buyun-jigai',
  name: '補運祭改',
  mark: '運',
  tagline: '',
  specialDateOnly: false,
}

function slot(id: string, date: string, state: SlotOption['state'] = 'available'): SlotOption {
  return {
    id,
    date,
    start: '10:00',
    end: '11:00',
    startsAt: `${date}T02:00:00.000Z`,
    endsAt: `${date}T03:00:00.000Z`,
    state,
    remaining: state === 'available' ? 1 : 0,
  }
}

const filled: AppointmentDraft = {
  serviceId: 'svc-1',
  date: '2026-12-20',
  slotId: 'slot-1',
  name: '  王小明 ',
  phone: '+886 912-345-678',
  lineId: ' ',
  note: ' 帶家人同行 ',
}

describe('validateStep', () => {
  it('服務：未選或已停止預約都會提示', () => {
    expect(validateStep(0, EMPTY_DRAFT).service).toBeDefined()
    expect(validateStep(0, filled, { services: [] }).service).toContain('暫停')
    expect(validateStep(0, filled, { services: [service] })).toEqual({})
  })

  it('時段：依最新查詢結果區分額滿、關閉與不存在', () => {
    expect(validateStep(1, { ...filled, slotId: '' }).time).toBe('請選擇預約時段')
    expect(validateStep(1, filled, { slots: [slot('slot-1', filled.date, 'full')] }).time).toContain('額滿')
    expect(validateStep(1, filled, { slots: [slot('slot-1', filled.date, 'closed')] }).time).toContain('暫停')
    expect(validateStep(1, filled, { slots: [] }).time).toContain('無法預約')
    expect(validateStep(1, filled, { slots: [slot('slot-1', filled.date)] })).toEqual({})
  })

  it('聯絡資料：姓名、電話必填，字數上限以去除前後空白計算', () => {
    const errors = validateStep(2, { ...filled, name: ' ', phone: '12345', note: 'x'.repeat(301) })
    expect(Object.keys(errors).sort()).toEqual(['name', 'note', 'phone'])
    expect(validateStep(2, filled)).toEqual({})
    expect(validateStep(2, { ...filled, name: '王'.repeat(31) }).name).toContain('30')
  })

  it('字數以字元計：罕用字（代理對）算 1 字，與 API 的 MaxLength 一致', () => {
    const rare = '𡘙'
    expect(validateStep(2, { ...filled, name: rare.repeat(30) }).name).toBeUndefined()
    expect(validateStep(2, { ...filled, name: rare.repeat(31) }).name).toContain('30')
    expect(validateStep(2, { ...filled, lineId: '😀'.repeat(50) }).lineId).toBeUndefined()
    expect(validateStep(2, { ...filled, lineId: '😀'.repeat(51) }).lineId).toContain('50')
    expect(validateStep(2, { ...filled, note: rare.repeat(300) }).note).toBeUndefined()
    expect(validateStep(2, { ...filled, note: rare.repeat(301) }).note).toContain('300')
  })
})

describe('textLength', () => {
  it('一般中英文與 String#length 相同', () => {
    expect(textLength('')).toBe(0)
    expect(textLength('王小明 abc')).toBe(7)
  })

  it('代理對（罕用字、emoji）算 1 字', () => {
    expect('𡘙'.length).toBe(2)
    expect(textLength('𡘙')).toBe(1)
    expect(textLength('陳𡘙明')).toBe(3)
    expect(textLength('😀😀')).toBe(2)
  })

  it('接在字後的異體字選擇符不另計', () => {
    expect(textLength('❤️')).toBe(1)
    expect(textLength('葛︎')).toBe(1)
  })
})

describe('firstErrorField／stepOfField', () => {
  it('依畫面順序找第一個錯誤，並對應到步驟', () => {
    expect(firstErrorField({ note: 'x', phone: 'y' })).toBe('phone')
    expect(stepOfField('time')).toBe(1)
    expect(stepOfField('phone')).toBe(2)
  })
})

describe('reconcileSelection（換服務時）', () => {
  const selection = { date: '2026-12-20', slotId: 'slot-1' }

  it('不知道新服務的時段時清除', () => {
    expect(reconcileSelection(selection, undefined)).toEqual({ date: '', slotId: '' })
  })

  it('所選時段仍可預約時保留', () => {
    expect(reconcileSelection(selection, [slot('slot-1', '2026-12-20')])).toEqual(selection)
  })

  it('時段不相容但同一天仍有可預約時段時只清時段', () => {
    expect(reconcileSelection(selection, [slot('slot-2', '2026-12-20')])).toEqual({ date: '2026-12-20', slotId: '' })
  })

  it('那一天沒有可預約時段時日期也清除', () => {
    expect(reconcileSelection(selection, [slot('slot-1', '2026-12-20', 'full')])).toEqual({ date: '', slotId: '' })
  })
})

describe('toPayload', () => {
  it('去除前後空白、正規化電話、省略空白的選填欄位', () => {
    expect(toPayload(filled)).toEqual({
      serviceId: 'svc-1',
      slotId: 'slot-1',
      participantName: '王小明',
      phone: '0912345678',
      note: '帶家人同行',
    })
  })
})

describe('nextSubmissionKey', () => {
  let counter = 0
  const createKey = () => `key-${++counter}`

  it('內容相同（網路重試）沿用同一個 key', () => {
    const first = nextSubmissionKey(null, toPayload(filled), createKey)
    const retry = nextSubmissionKey(first, toPayload({ ...filled, name: '王小明' }), createKey)
    expect(retry.key).toBe(first.key)
  })

  it('內容改變（例如改選時段）換新 key', () => {
    const first = nextSubmissionKey(null, toPayload(filled), createKey)
    const changed = nextSubmissionKey(first, toPayload({ ...filled, slotId: 'slot-2' }), createKey)
    expect(changed.key).not.toBe(first.key)
  })
})

describe('mapApiFieldErrors', () => {
  it('API 欄位名稱對應到表單欄位，未知欄位忽略', () => {
    expect(mapApiFieldErrors({ slotId: '時段已額滿', participantName: '請填寫姓名', phone: '電話格式錯誤', foo: 'x' })).toEqual({
      time: '時段已額滿',
      name: '請填寫姓名',
      phone: '電話格式錯誤',
    })
  })
})
