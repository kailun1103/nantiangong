import { describe, expect, it } from 'vitest'
import { computeBookingWindow, isWithinBookingWindow } from './booking-rules'

// 2026-12-09 23:30 台北（UTC 15:30）
const NOW = new Date('2026-12-09T15:30:00Z')

describe('computeBookingWindow', () => {
  it('沒有設定時預設明天起 30 天（台北日期）', () => {
    expect(computeBookingWindow(undefined, NOW)).toEqual({
      startOffsetDays: 1,
      days: 30,
      from: '2026-12-10',
      to: '2027-01-08',
    })
  })

  it('採用有效設定', () => {
    expect(computeBookingWindow({ startOffsetDays: 0, days: 7 }, NOW)).toMatchObject({ from: '2026-12-09', to: '2026-12-15' })
  })

  it('超出範圍或型別錯誤的設定改用預設值', () => {
    expect(computeBookingWindow({ startOffsetDays: 99, days: 0 }, NOW)).toMatchObject({ startOffsetDays: 1, days: 30 })
    expect(computeBookingWindow({ startOffsetDays: '2', days: 1.5 }, NOW)).toMatchObject({ startOffsetDays: 1, days: 30 })
  })

  it('UTC 已是隔天但台北仍是當天時不會提前（台北午夜後才換日）', () => {
    // 台北 2026-12-10 00:10 = UTC 12-09 16:10
    expect(computeBookingWindow(undefined, new Date('2026-12-09T16:10:00Z')).from).toBe('2026-12-11')
  })
})

describe('isWithinBookingWindow', () => {
  const window = computeBookingWindow(undefined, NOW)

  it('以台北日期判斷窗口邊界', () => {
    // 台北 12-10 00:00（UTC 12-09 16:00）是窗口第一天
    expect(isWithinBookingWindow(new Date('2026-12-09T16:00:00Z'), window, NOW)).toBe(true)
    // 台北 12-09 23:59 仍是今天，不在窗口內
    expect(isWithinBookingWindow(new Date('2026-12-09T15:59:00Z'), window, NOW)).toBe(false)
    // 台北 2027-01-08 23:00 是最後一天
    expect(isWithinBookingWindow(new Date('2027-01-08T15:00:00Z'), window, NOW)).toBe(true)
    // 台北 2027-01-09 00:00 超出
    expect(isWithinBookingWindow(new Date('2027-01-08T16:00:00Z'), window, NOW)).toBe(false)
  })

  it('窗口包含今天時，已開始的時段不可申請', () => {
    const todayWindow = computeBookingWindow({ startOffsetDays: 0, days: 1 }, NOW)
    expect(isWithinBookingWindow(new Date('2026-12-09T15:00:00Z'), todayWindow, NOW)).toBe(false)
    expect(isWithinBookingWindow(new Date('2026-12-09T15:45:00Z'), todayWindow, NOW)).toBe(true)
  })
})
