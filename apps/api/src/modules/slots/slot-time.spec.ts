import { describe, expect, it } from 'vitest'
import { buildSlotRange, shiftToDate, taipeiInstant, toSlotClock } from './slot-time'

describe('slot-time', () => {
  it('台北日期時間轉 instant', () => {
    expect(taipeiInstant('2026-12-10', '09:30').toISOString()).toBe('2026-12-10T01:30:00.000Z')
    expect(taipeiInstant('2026-12-10', '00:00').toISOString()).toBe('2026-12-09T16:00:00.000Z')
  })

  it('instant 轉台北日期與時間（跨 UTC 日）', () => {
    expect(toSlotClock(new Date('2026-12-09T16:30:00Z'), new Date('2026-12-09T17:30:00Z'))).toEqual({
      date: '2026-12-10',
      startTime: '00:30',
      endTime: '01:30',
    })
  })

  it('結束必須晚於開始', () => {
    expect(buildSlotRange('2026-12-10', '10:00', '10:00')).toBeUndefined()
    expect(buildSlotRange('2026-12-10', '10:00', '09:00')).toBeUndefined()
    expect(buildSlotRange('2026-12-10', '09:00', '10:00')?.endsAt.toISOString()).toBe('2026-12-10T02:00:00.000Z')
  })

  it('平移到其他日期保留台北時刻與長度', () => {
    const shifted = shiftToDate(new Date('2026-12-09T16:30:00Z'), new Date('2026-12-09T18:00:00Z'), '2026-12-20')
    expect(toSlotClock(shifted.startsAt, shifted.endsAt)).toEqual({ date: '2026-12-20', startTime: '00:30', endTime: '02:00' })
  })
})
