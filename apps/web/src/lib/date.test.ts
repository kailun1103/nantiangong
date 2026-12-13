import { describe, expect, it } from 'vitest'
import {
  addDays,
  combineDateTime,
  dateParts,
  diffDays,
  formatDate,
  formatTimeRange,
  taipeiParts,
  taipeiToday,
  toInstant,
  toTaipeiISODate,
} from './date'

// vitest.config.ts 以 America/Los_Angeles 執行；若程式誤用本地時區，以下跨日案例會失敗
describe('台北的今天', () => {
  it('執行環境不是台北時區', () => {
    expect(new Date('2026-12-08T16:00:00Z').getDate()).not.toBe(9)
  })

  it('UTC 15:59:59 仍是台北同一天，16:00 起換日', () => {
    expect(taipeiToday(new Date('2026-12-08T15:59:59.999Z'))).toBe('2026-12-08')
    expect(taipeiToday(new Date('2026-12-08T16:00:00.000Z'))).toBe('2026-12-09')
  })

  it('跨年邊界以台北時間判斷', () => {
    expect(toTaipeiISODate(new Date('2026-12-31T15:59:59Z'))).toBe('2026-12-31')
    expect(toTaipeiISODate(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01')
  })
})

describe('曆日計算', () => {
  it('跨月、跨年與閏年', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('相差天數', () => {
    expect(diffDays('2026-12-08', '2027-01-08')).toBe(31)
    expect(diffDays('2026-12-08', '2026-12-01')).toBe(-7)
  })

  it('星期與中文日期不受執行時區影響', () => {
    expect(dateParts('2026-12-06')).toEqual({ year: 2026, month: 12, day: 6, weekday: '日' })
    expect(formatDate('2026-12-08')).toBe('2026年12月8日（二）')
  })

  it('不存在的日期與錯誤格式直接報錯', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError)
    expect(() => formatDate('2026/12/08')).toThrow(RangeError)
  })
})

describe('台北日期加時間', () => {
  it('換算成正確的時間點（UTC+8）', () => {
    expect(combineDateTime('2026-12-09', '09:30').toISOString()).toBe('2026-12-09T01:30:00.000Z')
    expect(combineDateTime('2026-12-09', '00:00').toISOString()).toBe('2026-12-08T16:00:00.000Z')
  })

  it('沒有時間時視為台北當天結束', () => {
    expect(combineDateTime('2026-12-09').toISOString()).toBe('2026-12-09T15:59:59.999Z')
  })

  it('錯誤的時間格式直接報錯', () => {
    expect(() => combineDateTime('2026-12-09', '9:30')).toThrow(RangeError)
  })
})

describe('時間顯示', () => {
  it('formatTimeRange：有結束時間時顯示起訖，沒有時只顯示開始，沒有開始時不顯示', () => {
    expect(formatTimeRange('10:00', '11:30')).toBe('10:00–11:30')
    expect(formatTimeRange('10:00')).toBe('10:00')
    expect(formatTimeRange(undefined, '11:30')).toBeUndefined()
  })

  it('taipeiParts：API 的 UTC 時間換成台北曆日與時分（跨日）', () => {
    expect(taipeiParts(new Date('2026-12-08T16:30:00Z'))).toEqual({ date: '2026-12-09', hour: 0, minute: 30 })
  })

  it('toInstant：接受 Date 或 ISO 字串，無法解析時報錯而不是顯示 Invalid Date', () => {
    expect(toInstant('2026-12-09T01:30:00.000Z').toISOString()).toBe('2026-12-09T01:30:00.000Z')
    const now = new Date('2026-12-09T01:30:00.000Z')
    expect(toInstant(now)).toBe(now)
    expect(() => toInstant('not-a-date')).toThrow(RangeError)
    expect(() => toInstant(new Date(Number.NaN))).toThrow(RangeError)
  })
})
