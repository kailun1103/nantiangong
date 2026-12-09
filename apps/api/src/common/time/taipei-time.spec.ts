import { describe, expect, it } from 'vitest'
import {
  addDays,
  diffDays,
  formatTaipeiDateTime,
  isDateString,
  TAIPEI_TIME_ZONE,
  taipeiDayRange,
  taipeiToday,
  toTaipeiDateString,
} from './taipei-time'

describe('taipei-time', () => {
  it('UTC 16:00 之後屬於台北的隔天', () => {
    expect(toTaipeiDateString(new Date('2026-12-08T15:59:59.999Z'))).toBe('2026-12-08')
    expect(toTaipeiDateString(new Date('2026-12-08T16:00:00.000Z'))).toBe('2026-12-09')
    expect(taipeiToday(new Date('2026-12-31T16:30:00Z'))).toBe('2027-01-01')
  })

  it('與 Intl 的 Asia/Taipei 結果一致', () => {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: TAIPEI_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    for (const iso of ['2026-01-01T00:00:00Z', '2026-06-30T17:00:00Z', '2026-12-08T15:59:00Z', '2030-03-10T23:00:00Z']) {
      const instant = new Date(iso)
      expect(toTaipeiDateString(instant)).toBe(formatter.format(instant))
    }
  })

  it('某日起訖 instant 為台北 00:00 到隔日 00:00', () => {
    const range = taipeiDayRange('2026-12-09')
    expect(range.start.toISOString()).toBe('2026-12-08T16:00:00.000Z')
    expect(range.end.toISOString()).toBe('2026-12-09T16:00:00.000Z')
  })

  it('加減天數跨月與跨年', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
    expect(addDays('2026-12-08', 0)).toBe('2026-12-08')
    expect(diffDays('2026-12-08', '2027-01-07')).toBe(30)
  })

  it('驗證日期字串並拒絕不存在的日期', () => {
    expect(isDateString('2026-02-28')).toBe(true)
    expect(isDateString('2026-02-30')).toBe(false)
    expect(isDateString('2026-2-3')).toBe(false)
    expect(() => taipeiDayRange('2026-13-01')).toThrow(RangeError)
  })

  it('顯示台北時間', () => {
    expect(formatTaipeiDateTime(new Date('2026-12-08T17:05:00Z'))).toBe('2026-12-09 01:05')
  })
})
