import { describe, expect, it } from 'vitest'
import { formatDuration, formatMinutes, isContiguous, minutesBetween } from './duration'

describe('duration', () => {
  it('計算分鐘數，無效或倒序時為 0', () => {
    expect(minutesBetween('2026-12-11T01:00:00.000Z', '2026-12-11T04:00:00.000Z')).toBe(180)
    expect(minutesBetween('2026-12-11T04:00:00.000Z', '2026-12-11T01:00:00.000Z')).toBe(0)
    expect(minutesBetween('not-a-date', '2026-12-11T01:00:00.000Z')).toBe(0)
  })

  it('格式化長度', () => {
    expect(formatMinutes(60)).toBe('1 小時')
    expect(formatMinutes(90)).toBe('1 小時 30 分')
    expect(formatMinutes(45)).toBe('45 分鐘')
    expect(formatDuration('2026-12-11T01:00:00.000Z', '2026-12-11T03:00:00.000Z')).toBe('2 小時')
  })

  it('判斷時段是否前後相接（不同時區寫法視為同一時間點）', () => {
    expect(isContiguous('2026-12-11T02:00:00.000Z', '2026-12-11T10:00:00+08:00')).toBe(true)
    expect(isContiguous('2026-12-11T02:00:00.000Z', '2026-12-11T02:30:00.000Z')).toBe(false)
  })
})
