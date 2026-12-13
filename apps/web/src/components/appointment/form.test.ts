import { describe, expect, it } from 'vitest'
import { combineDateTime, taipeiParts } from '../../lib/date'
import type { BookableService, SlotOption } from './api'
import {
  EMPTY_DRAFT,
  MAX_SLOT_COUNT,
  consecutiveRun,
  durationOptions,
  firstErrorField,
  formatTimeSpan,
  keepAvailableRange,
  mapApiFieldErrors,
  nextSubmissionKey,
  payloadFingerprint,
  rangeSummary,
  reconcileSelection,
  runLimitText,
  selectedRange,
  spanOf,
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
  allowMultiSlot: false,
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

const pad = (n: number) => String(n).padStart(2, '0')

/** 台北 date 的 start（HH:mm）起、長 minutes 分鐘的時段 */
function timed(id: string, date: string, start: string, state: SlotOption['state'] = 'available', minutes = 60): SlotOption {
  const startsAt = combineDateTime(date, start)
  const endsAt = new Date(startsAt.getTime() + minutes * 60_000)
  const end = taipeiParts(endsAt)
  return {
    id,
    date,
    start,
    end: `${pad(end.hour)}:${pad(end.minute)}`,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    state,
    remaining: state === 'available' ? 1 : 0,
  }
}

const DAY = '2026-12-11'
const ids = (slots: SlotOption[]) => slots.map((s) => s.id)

const filled: AppointmentDraft = {
  serviceId: 'svc-1',
  date: '2026-12-20',
  slotId: 'slot-1',
  slotCount: 1,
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

  it('時段：依最新查詢結果區分已被預約、關閉與不存在', () => {
    expect(validateStep(1, { ...filled, slotId: '' }).time).toBe('請選擇預約時段')
    expect(validateStep(1, filled, { slots: [slot('slot-1', filled.date, 'full')] }).time).toBe('這個時段剛剛被預約了，請改選其他時段')
    expect(validateStep(1, filled, { slots: [slot('slot-1', filled.date, 'closed')] }).time).toContain('暫停')
    expect(validateStep(1, filled, { slots: [] }).time).toContain('無法預約')
    expect(validateStep(1, filled, { slots: [slot('slot-1', filled.date)] })).toEqual({})
  })

  it('日期與時段都沒選時，兩個欄位都提示，時段提示先選日期', () => {
    expect(validateStep(1, { ...filled, date: '', slotId: '' })).toEqual({ date: '請選擇預約日期', time: '選好日期後，請再選擇時段' })
  })

  it('電話只填空白時提示必填，不是格式錯誤', () => {
    expect(validateStep(2, { ...filled, phone: '   ' }).phone).toBe('請填寫聯絡電話')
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
  const selection = { date: '2026-12-20', slotId: 'slot-1', slotCount: 1 }

  it('不知道新服務的時段時清除', () => {
    expect(reconcileSelection(selection, undefined)).toEqual({ date: '', slotId: '', slotCount: 1 })
  })

  it('所選時段仍可預約時保留', () => {
    expect(reconcileSelection(selection, [slot('slot-1', '2026-12-20')])).toEqual(selection)
  })

  it('時段不相容但同一天仍有可預約時段時只清時段', () => {
    expect(reconcileSelection(selection, [slot('slot-2', '2026-12-20')])).toEqual({ date: '2026-12-20', slotId: '', slotCount: 1 })
  })

  it('那一天沒有可預約時段時日期也清除', () => {
    expect(reconcileSelection(selection, [slot('slot-1', '2026-12-20', 'full')])).toEqual({ date: '', slotId: '', slotCount: 1 })
  })

  describe('連續多個時段', () => {
    const multi = { date: DAY, slotId: 'h10', slotCount: 3 }

    it('整段仍可預約時保留長度', () => {
      const slots = [timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00'), timed('h12', DAY, '12:00')]
      expect(reconcileSelection(multi, slots, true)).toEqual(multi)
    })

    it('後面的時段不能預約時縮短到仍可連續預約的長度', () => {
      const slots = [timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00'), timed('h12', DAY, '12:00', 'full')]
      expect(reconcileSelection(multi, slots, true)).toEqual({ ...multi, slotCount: 2 })
    })

    it('新服務不開放連續預約時長度回到 1', () => {
      const slots = [timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00'), timed('h12', DAY, '12:00')]
      expect(reconcileSelection(multi, slots, false)).toEqual({ ...multi, slotCount: 1 })
      expect(reconcileSelection(multi, slots)).toEqual({ ...multi, slotCount: 1 })
    })

    it('起始時段不能預約時清除時段，長度回到 1', () => {
      const slots = [timed('h10', DAY, '10:00', 'closed'), timed('h11', DAY, '11:00')]
      expect(reconcileSelection(multi, slots, true)).toEqual({ date: DAY, slotId: '', slotCount: 1 })
    })
  })
})

describe('keepAvailableRange（送出前後發現時段有變）', () => {
  const day = [timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00'), timed('h12', DAY, '12:00')]

  it('不知道最新時段或起始時段不能預約：清除時段', () => {
    expect(keepAvailableRange({ slotId: 'h10', slotCount: 2 }, undefined, true)).toEqual({ slotId: '', slotCount: 1 })
    expect(keepAvailableRange({ slotId: 'h10', slotCount: 1 }, [timed('h10', DAY, '10:00', 'full')], false)).toEqual({
      slotId: '',
      slotCount: 1,
    })
    expect(keepAvailableRange({ slotId: 'gone', slotCount: 2 }, day, true)).toEqual({ slotId: '', slotCount: 1 })
  })

  it('整段仍可預約時不變；後面有時段已被預約時縮短', () => {
    expect(keepAvailableRange({ slotId: 'h10', slotCount: 3 }, day, true)).toEqual({ slotId: 'h10', slotCount: 3 })
    const later = [day[0], day[1], timed('h12', DAY, '12:00', 'full')]
    expect(keepAvailableRange({ slotId: 'h10', slotCount: 3 }, later, true)).toEqual({ slotId: 'h10', slotCount: 2 })
  })

  it('不開放連續預約時只保留起始時段', () => {
    expect(keepAvailableRange({ slotId: 'h10', slotCount: 3 }, day, false)).toEqual({ slotId: 'h10', slotCount: 1 })
  })
})

describe('consecutiveRun（從開始時段最多可以連續預約多久）', () => {
  it('遇到已被預約或暫停受理的時段就停，並回報是哪一個', () => {
    const full = consecutiveRun(
      [timed('h09', DAY, '09:00'), timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00'), timed('h12', DAY, '12:00', 'full'), timed('h13', DAY, '13:00')],
      'h10',
    )
    expect(ids(full.slots)).toEqual(['h10', 'h11'])
    expect(full.end).toEqual({ reason: 'full', slot: expect.objectContaining({ id: 'h12' }) })

    const closed = consecutiveRun([timed('h15', DAY, '15:00'), timed('h16', DAY, '16:00', 'closed')], 'h15')
    expect(ids(closed.slots)).toEqual(['h15'])
    expect(closed.end).toEqual({ reason: 'closed', slot: expect.objectContaining({ id: 'h16' }) })
  })

  it('中間有空檔時停在空檔前；已是當天最後一個時段時停在最後', () => {
    const gap = consecutiveRun([timed('h09', DAY, '09:00'), timed('h10', DAY, '10:00'), timed('h13', DAY, '13:00')], 'h09')
    expect(ids(gap.slots)).toEqual(['h09', 'h10'])
    expect(gap.end).toEqual({ reason: 'gap' })

    const last = consecutiveRun([timed('h16', DAY, '16:00'), timed('h17', DAY, '17:00')], 'h16')
    expect(ids(last.slots)).toEqual(['h16', 'h17'])
    expect(last.end).toEqual({ reason: 'last' })
  })

  it('以時間點比較是否緊接，不受排序與 ISO 字串格式影響', () => {
    const first = timed('h10', DAY, '10:00')
    const second = { ...timed('h11', DAY, '11:00'), startsAt: `${DAY}T11:00:00+08:00` }
    expect(ids(consecutiveRun([second, first], 'h10').slots)).toEqual(['h10', 'h11'])
  })

  it('只接同一個台北曆日的時段', () => {
    const night = timed('late', DAY, '23:00')
    const nextDay = timed('early', '2026-12-12', '00:00')
    expect(night.endsAt).toBe(nextDay.startsAt)
    const run = consecutiveRun([night, nextDay], 'late')
    expect(ids(run.slots)).toEqual(['late'])
    expect(run.end).toEqual({ reason: 'last' })
  })

  it('最多 24 個時段，也可指定上限', () => {
    const many = Array.from({ length: 30 }, (_, i) => timed(`m${i}`, DAY, `${pad(8 + Math.floor(i / 2))}:${i % 2 ? '30' : '00'}`, 'available', 30))
    const capped = consecutiveRun(many, 'm0')
    expect(capped.slots).toHaveLength(MAX_SLOT_COUNT)
    expect(capped.end).toEqual({ reason: 'limit' })
    expect(consecutiveRun(many, 'm0', 2).slots).toHaveLength(2)
  })

  it('起始時段不存在或不能預約時為空', () => {
    expect(consecutiveRun([], 'x')).toEqual({ slots: [], end: { reason: 'missing' } })
    const run = consecutiveRun([timed('h10', DAY, '10:00', 'full')], 'h10')
    expect(run.slots).toEqual([])
    expect(run.end.reason).toBe('full')
  })
})

describe('預約長度的選項與說明文字', () => {
  const day = [timed('h15', DAY, '15:00'), timed('h16', DAY, '16:00'), timed('h17', DAY, '17:00', 'full')]

  it('選項以實際長度標示，第二個起加上結束時間', () => {
    const run = consecutiveRun([timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00'), timed('h12', DAY, '12:00')], 'h10')
    expect(durationOptions(run)).toEqual([
      { count: 1, label: '1 小時' },
      { count: 2, label: '2 小時（到 12:00）' },
      { count: 3, label: '3 小時（到 13:00）' },
    ])
  })

  it('時段不是一小時時不寫死「一個時段＝一小時」', () => {
    const run = consecutiveRun(
      [timed('a', DAY, '09:30', 'available', 30), timed('b', DAY, '10:00', 'available', 30), timed('c', DAY, '10:30', 'available', 30)],
      'a',
    )
    expect(durationOptions(run).map((o) => o.label)).toEqual(['30 分鐘', '1 小時（到 10:30）', '1 小時 30 分（到 11:00）'])
    expect(durationOptions({ slots: [], end: { reason: 'missing' } })).toEqual([])
  })

  it('說明最多可以連續預約多久與原因', () => {
    expect(runLimitText(consecutiveRun(day, 'h15'))).toBe('從 15:00 開始，最多可以連續預約 2 小時（17:00 的時段已有人預約）')
    const closed = [day[0], timed('h16', DAY, '16:00', 'closed')]
    expect(runLimitText(consecutiveRun(closed, 'h15'))).toBe('從 15:00 開始，最多可以連續預約 1 小時（16:00 的時段暫停受理）')
    const gap = [day[0], day[1], timed('h18', DAY, '18:00')]
    expect(runLimitText(consecutiveRun(gap, 'h15'))).toBe('從 15:00 開始，最多可以連續預約 2 小時（17:00 之後沒有接續的時段）')
    expect(runLimitText(consecutiveRun([day[0], day[1]], 'h15'))).toBe('從 15:00 開始，最多可以連續預約 2 小時（已是當天最後一個時段）')
  })

  it('所選時間摘要與時段文字', () => {
    const range = consecutiveRun(day, 'h15').slots
    expect(rangeSummary(range)).toBe('12月11日（週五）15:00–17:00，共 2 小時')
    const span = spanOf(range)
    expect(span).toEqual({ start: '15:00', end: '17:00', startsAt: range[0].startsAt, endsAt: range[1].endsAt })
    expect(span && formatTimeSpan(span, range.length)).toBe('15:00–17:00（共 2 小時）')
    expect(formatTimeSpan({ ...range[0] }, 1)).toBe('15:00–16:00')
    expect(spanOf([])).toBeUndefined()
  })

  it('達到一筆預約的時段上限時說明上限；沒有可預約的時段時不顯示說明', () => {
    const run = consecutiveRun([timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00'), timed('h12', DAY, '12:00')], 'h10', 2)
    expect(runLimitText(run)).toBe(`從 10:00 開始，最多可以連續預約 2 小時（一筆預約最多 ${MAX_SLOT_COUNT} 個時段）`)
    expect(runLimitText({ slots: [], end: { reason: 'missing' } })).toBe('')
    expect(rangeSummary([])).toBe('')
  })
})

describe('selectedRange（確認步驟顯示的整段時間）', () => {
  it('不論目前是否可預約，取出緊接的時段；時段不連續或不存在時為 undefined', () => {
    const day = [timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00', 'full'), timed('h13', DAY, '13:00')]
    expect(ids(selectedRange(day, 'h10', 2) ?? [])).toEqual(['h10', 'h11'])
    expect(selectedRange(day, 'h10', 3)).toBeUndefined()
    expect(selectedRange(day, 'gone', 1)).toBeUndefined()
    expect(ids(selectedRange(day, 'h13', 1) ?? [])).toEqual(['h13'])
  })
})

describe('validateStep：連續多個時段', () => {
  const draft: AppointmentDraft = { ...filled, date: DAY, slotId: 'h10', slotCount: 3 }
  const day = [timed('h10', DAY, '10:00'), timed('h11', DAY, '11:00'), timed('h12', DAY, '12:00')]

  it('整段都可預約時通過', () => {
    expect(validateStep(1, draft, { slots: day })).toEqual({})
    expect(validateStep(1, draft, { slots: day, allowMultiSlot: true })).toEqual({})
  })

  it('後面的時段已被預約或暫停受理時說明是哪一個時段、最多能預約到哪裡', () => {
    const full = validateStep(1, draft, { slots: [day[0], day[1], timed('h12', DAY, '12:00', 'full')] }).time
    expect(full).toBe('您選的時間中，12:00–13:00 的時段剛剛被預約了，從 10:00 開始最多只能預約到 12:00，請重新選擇要預約多久')
    const closed = validateStep(1, draft, { slots: [day[0], timed('h11', DAY, '11:00', 'closed'), day[2]] }).time
    expect(closed).toBe('您選的時間中，11:00–12:00 的時段已暫停受理，從 10:00 開始最多只能預約到 11:00，請重新選擇要預約多久')
    const gone = validateStep(1, draft, { slots: [day[0], day[1]] }).time
    expect(gone).toBe('您選的時間中，12:00 之後的時段已無法預約，從 10:00 開始最多只能預約到 12:00，請重新選擇要預約多久')
  })

  it('起始時段本身的問題沿用單一時段的訊息', () => {
    expect(validateStep(1, draft, { slots: [timed('h10', DAY, '10:00', 'full'), day[1], day[2]] }).time).toBe('這個時段剛剛被預約了，請改選其他時段')
  })

  it('服務已不開放連續預約，或長度超出範圍時提示', () => {
    expect(validateStep(1, draft, { slots: day, allowMultiSlot: false }).time).toContain('只能預約一個時段')
    expect(validateStep(1, { ...draft, slotCount: MAX_SLOT_COUNT + 1 }, { slots: day }).time).toContain('24')
    expect(validateStep(1, { ...draft, slotCount: 0 }, { slots: day }).time).toContain('預約多久')
    expect(validateStep(1, { ...draft, slotCount: 1 }, { slots: day, allowMultiSlot: false })).toEqual({})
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

  it('單一時段不送 slotCount，請求內容與以前完全相同', () => {
    const payload = toPayload(filled)
    expect('slotCount' in payload).toBe(false)
    expect(JSON.stringify(payload)).toBe('{"serviceId":"svc-1","slotId":"slot-1","participantName":"王小明","phone":"0912345678","note":"帶家人同行"}')
  })

  it('連續多個時段時送出 slotCount', () => {
    expect(toPayload({ ...filled, slotCount: 3 })).toEqual({
      serviceId: 'svc-1',
      slotId: 'slot-1',
      slotCount: 3,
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

  it('改了預約長度也換新 key', () => {
    const first = nextSubmissionKey(null, toPayload({ ...filled, slotCount: 2 }), createKey)
    const longer = nextSubmissionKey(first, toPayload({ ...filled, slotCount: 3 }), createKey)
    const single = nextSubmissionKey(longer, toPayload(filled), createKey)
    expect(longer.key).not.toBe(first.key)
    expect(single.key).not.toBe(longer.key)
    expect(payloadFingerprint(toPayload(filled))).toBe(payloadFingerprint(toPayload({ ...filled, slotCount: 1 })))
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

  it('連續時段數（slotCount）的錯誤顯示在時段欄位', () => {
    expect(mapApiFieldErrors({ slotCount: '這項服務只能預約一個時段' })).toEqual({ time: '這項服務只能預約一個時段' })
  })
})
