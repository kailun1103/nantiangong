import { describe, expect, it } from 'vitest'
import { formatAdminDate, formatAdminDateTime, formatAdminTime, formatCalendarDay, formatWaitingTime } from './format'

describe('後台台北時間格式', () => {
  it('UTC 時間點換成台北日期與時間（跨日）', () => {
    expect(formatAdminDateTime('2026-12-08T16:05:00Z')).toBe('2026/12/09（三）00:05')
    expect(formatAdminDate('2026-12-08T15:59:00Z')).toBe('2026/12/08（二）')
    expect(formatAdminTime(new Date('2026-12-08T06:30:00Z'))).toBe('14:30')
  })

  it('曆日不做時區換算', () => {
    expect(formatCalendarDay('2027-01-01')).toBe('2027/01/01（五）')
  })

  it('無法解析的時間直接報錯，不顯示 Invalid Date', () => {
    expect(() => formatAdminDateTime('not-a-date')).toThrow(RangeError)
  })
})

describe('等待時間', () => {
  const now = new Date('2026-12-08T12:00:00Z')

  it('依長短選擇單位', () => {
    expect(formatWaitingTime('2026-12-08T11:59:30Z', now)).toBe('剛剛')
    expect(formatWaitingTime('2026-12-08T11:15:00Z', now)).toBe('45 分鐘')
    expect(formatWaitingTime('2026-12-08T09:00:00Z', now)).toBe('3 小時')
    expect(formatWaitingTime('2026-12-08T08:50:00Z', now)).toBe('3 小時 10 分鐘')
    expect(formatWaitingTime('2026-12-06T07:00:00Z', now)).toBe('2 天 5 小時')
  })

  it('未來時間（時鐘誤差）視為剛剛', () => {
    expect(formatWaitingTime('2026-12-08T12:00:05Z', now)).toBe('剛剛')
  })
})
