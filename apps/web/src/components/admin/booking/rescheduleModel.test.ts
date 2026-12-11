import { describe, expect, it } from 'vitest'
import {
  MAX_SLOT_COUNT,
  buildRescheduleChoices,
  consecutiveRun,
  defaultSlotCount,
  isHeldBy,
  mapRescheduleFieldErrors,
  maxSlotCount,
  resolveSlotCount,
  slotAvailability,
  type RescheduleSlot,
  type RescheduleTarget,
} from './rescheduleModel'

const SERVICE = 'svc'
const OTHER = 'other'

/** 台北時間的時段（API 的 startsAt／endsAt 為 UTC ISO） */
function slot(id: string, date: string, startTime: string, endTime: string, extra: Partial<RescheduleSlot> = {}): RescheduleSlot {
  const iso = (d: string, time: string) => new Date(`${d}T${time}:00+08:00`).toISOString()
  // 24:00 寫成隔天 00:00
  const endsAt = endTime === '24:00' ? iso(nextDay(date), '00:00') : iso(date, endTime)
  return {
    id,
    date,
    startTime,
    endTime,
    startsAt: iso(date, startTime),
    endsAt,
    isOpen: true,
    remaining: 2,
    services: [
      { id: SERVICE, code: 'svc', name: '補運祭改' },
      { id: OTHER, code: 'other', name: '命盤論事' },
    ],
    ...extra,
  }
}

function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

const DAY = '2026-12-11'
const s9 = slot('s9', DAY, '09:00', '10:00')
const s10 = slot('s10', DAY, '10:00', '11:00')
const s11 = slot('s11', DAY, '11:00', '12:00')
const s12 = slot('s12', DAY, '12:00', '13:00')
// 13:00–14:00 沒有時段：連續到 13:00 為止
const s14 = slot('s14', DAY, '14:00', '15:00')
const all = [s14, s12, s11, s10, s9]

/** 前一天，所有時段都還沒開始 */
const BEFORE = Date.parse('2026-12-10T00:00:00Z')

/** 目前占用 10:00–12:00（兩個時段）的預約 */
const twoSlots: RescheduleTarget = { service: { id: SERVICE }, slot: { id: s10.id, startsAt: s10.startsAt }, endSlot: { endsAt: s11.endsAt }, slotCount: 2 }
/** 目前只占 10:00–11:00 的預約 */
const oneSlot: RescheduleTarget = { service: { id: SERVICE }, slot: { id: s10.id, startsAt: s10.startsAt }, endSlot: { endsAt: s10.endsAt }, slotCount: 1 }

const ids = (slots: readonly RescheduleSlot[]) => slots.map((s) => s.id)

describe('isHeldBy／slotAvailability', () => {
  it('時間落在原本的開始 ～ 結束之間的時段，是這筆預約目前占用的', () => {
    expect([s9, s10, s11, s12].map((s) => isHeldBy(s, twoSlots))).toEqual([false, true, true, false])
  })

  it('本筆占用的時段多算回 1 位，而且已關閉、已額滿也可以繼續使用', () => {
    const closedFull = { ...s11, isOpen: false, remaining: 0 }
    expect(slotAvailability(closedFull, twoSlots, BEFORE)).toEqual({ held: true, remaining: 1, blockedReason: null })
  })

  it('其他時段必須開放、尚未開始、至少剩 1 位', () => {
    expect(slotAvailability({ ...s12, isOpen: false }, twoSlots, BEFORE).blockedReason).toBe('已關閉')
    expect(slotAvailability({ ...s12, remaining: 0 }, twoSlots, BEFORE).blockedReason).toBe('額滿')
    expect(slotAvailability(s12, twoSlots, Date.parse(s12.startsAt)).blockedReason).toBe('已開始')
    expect(slotAvailability(s12, twoSlots, BEFORE)).toEqual({ held: false, remaining: 2, blockedReason: null })
  })
})

describe('consecutiveRun', () => {
  const options = { serviceId: SERVICE, appointment: twoSlots, now: BEFORE, max: MAX_SLOT_COUNT }

  it('同一天、時間緊接的時段連成一段，中間有空檔就停止', () => {
    expect(ids(consecutiveRun(all, s9, options))).toEqual(['s9', 's10', 's11', 's12'])
    expect(ids(consecutiveRun(all, s14, options))).toEqual(['s14'])
  })

  it('遇到額滿、關閉或不接受此服務的時段就停止（本筆占用的時段除外）', () => {
    const fullNoon = { ...s12, remaining: 0 }
    expect(ids(consecutiveRun([s9, s10, s11, fullNoon], s9, options))).toEqual(['s9', 's10', 's11'])
    const heldClosed = { ...s11, isOpen: false, remaining: 0 }
    expect(ids(consecutiveRun([s9, s10, heldClosed, s12], s9, options))).toEqual(['s9', 's10', 's11', 's12'])
    const otherOnly = { ...s10, services: [{ id: OTHER, code: 'other', name: '命盤論事' }] }
    expect(ids(consecutiveRun([s9, otherOnly, s11], s9, options))).toEqual(['s9'])
  })

  it('最多 max 個；第一個時段不能使用時為空', () => {
    expect(ids(consecutiveRun(all, s9, { ...options, max: 2 }))).toEqual(['s9', 's10'])
    expect(consecutiveRun(all, { ...s9, isOpen: false }, options)).toEqual([])
  })

  it('不跨日：午夜後的時段即使緊接也不算', () => {
    const late = slot('late', DAY, '23:00', '24:00')
    const early = slot('early', nextDay(DAY), '00:00', '01:00')
    expect(ids(consecutiveRun([late, early], late, options))).toEqual(['late'])
  })

  it('以時間點比較是否緊接，不受 ISO 字串格式影響', () => {
    const next = { ...s10, startsAt: s10.startsAt.replace('.000Z', 'Z') }
    expect(ids(consecutiveRun([s9, next], s9, options))).toEqual(['s9', 's10'])
  })
})

describe('buildRescheduleChoices', () => {
  it('可連續預約的服務：原本的第一個時段可以改時段數，但不能選與目前相同的時段數', () => {
    const choices = buildRescheduleChoices(all, twoSlots, { serviceId: SERVICE, allowMultiSlot: true, now: BEFORE })
    expect(ids(choices.map((c) => c.slot))).toEqual(['s9', 's10', 's11', 's12', 's14'])
    const own = choices.find((c) => c.slot.id === 's10')
    expect(own).toMatchObject({ held: true, remaining: 3, currentCount: 2, counts: [1, 3], disabledReason: null })
    expect(own && ids(own.run)).toEqual(['s10', 's11', 's12'])
    expect(own && defaultSlotCount(own, twoSlots)).toBe(1)

    const earlier = choices.find((c) => c.slot.id === 's9')
    expect(earlier).toMatchObject({ held: false, currentCount: null, counts: [1, 2, 3, 4] })
    // 沿用原本的時段數
    expect(earlier && defaultSlotCount(earlier, twoSlots)).toBe(2)
  })

  it('只能約一個時段的服務：與目前相同的安排不能選（與改版前相同）', () => {
    const choices = buildRescheduleChoices(all, oneSlot, { serviceId: SERVICE, allowMultiSlot: false, now: BEFORE })
    expect(choices.find((c) => c.slot.id === 's10')).toMatchObject({ disabledReason: '目前的安排', counts: [] })
    expect(choices.find((c) => c.slot.id === 's11')).toMatchObject({ counts: [1], disabledReason: null, remaining: 2 })
  })

  it('原本占多個時段、服務已關閉連續預約：可以維持或縮短原本的長度，不能變長', () => {
    const choices = buildRescheduleChoices(all, twoSlots, { serviceId: SERVICE, allowMultiSlot: false, now: BEFORE })
    const own = choices.find((c) => c.slot.id === 's10')
    expect(own).toMatchObject({ counts: [1], disabledReason: null })
    expect(own && ids(own.run)).toEqual(['s10', 's11'])
    expect(own && defaultSlotCount(own, twoSlots)).toBe(1)

    // 換到其他開始時間：最多仍是原本的 2 個時段，預設沿用原本的長度
    const earlier = choices.find((c) => c.slot.id === 's9')
    expect(earlier).toMatchObject({ counts: [1, 2] })
    expect(earlier && defaultSlotCount(earlier, twoSlots)).toBe(2)
  })

  it('maxSlotCount：服務允許時不限；沒開放時維持原服務可到原本長度，換服務只能一個', () => {
    expect(maxSlotCount(twoSlots, { serviceId: SERVICE, allowMultiSlot: true })).toBe(MAX_SLOT_COUNT)
    expect(maxSlotCount(twoSlots, { serviceId: SERVICE, allowMultiSlot: false })).toBe(2)
    expect(maxSlotCount(twoSlots, { serviceId: OTHER, allowMultiSlot: false })).toBe(1)
    expect(maxSlotCount(oneSlot, { serviceId: SERVICE, allowMultiSlot: false })).toBe(1)
  })

  it('換服務時，原本的時段不算「目前的安排」', () => {
    const choices = buildRescheduleChoices(all, oneSlot, { serviceId: OTHER, allowMultiSlot: false, now: BEFORE })
    expect(choices.find((c) => c.slot.id === 's10')).toMatchObject({ currentCount: null, counts: [1], disabledReason: null })
  })

  it('只列出接受此服務的時段；已開始的時段不列出（本筆占用的除外）', () => {
    const otherOnly = { ...s12, services: [{ id: OTHER, code: 'other', name: '命盤論事' }] }
    const during = Date.parse(s10.startsAt) + 30 * 60 * 1000
    const choices = buildRescheduleChoices([s9, s10, s11, otherOnly], twoSlots, { serviceId: SERVICE, allowMultiSlot: true, now: during })
    expect(ids(choices.map((c) => c.slot))).toEqual(['s10', 's11'])
  })

  it('不能使用的時段附上原因', () => {
    const choices = buildRescheduleChoices([{ ...s9, remaining: 0 }, { ...s12, isOpen: false }], twoSlots, { serviceId: SERVICE, allowMultiSlot: true, now: BEFORE })
    expect(choices.map((c) => c.disabledReason)).toEqual(['額滿', '已關閉'])
    expect(choices.every((c) => c.counts.length === 0)).toBe(true)
  })
})

describe('resolveSlotCount／mapRescheduleFieldErrors', () => {
  it('使用者選的時段數仍可選時沿用，否則回到預設', () => {
    const choice = { counts: [1, 2, 3] }
    expect(resolveSlotCount(choice, oneSlot, 3)).toBe(3)
    expect(resolveSlotCount(choice, oneSlot, 5)).toBe(1)
    expect(resolveSlotCount(choice, twoSlots, null)).toBe(2)
    expect(resolveSlotCount({ counts: [2, 3] }, oneSlot, null)).toBe(2)
  })

  it('時段數與時段的欄位錯誤顯示在「新的時段」', () => {
    expect(mapRescheduleFieldErrors({ slotCount: '時段數不正確' })).toEqual({ slot: '時段數不正確' })
    expect(mapRescheduleFieldErrors({ slotId: '時段不存在', reason: '請填寫原因' })).toEqual({ slot: '時段不存在', reason: '請填寫原因' })
    expect(mapRescheduleFieldErrors({})).toEqual({})
  })
})
