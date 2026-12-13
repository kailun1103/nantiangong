import { describe, expect, it } from 'vitest'
import { formatMonth, groupSlotsByDate, isMonth, monthGrid, monthOf, shiftMonth, slotClock, weekdayLabel, weeklyDates } from './slotUtils'

function slot(id: string, date: string, startTime: string, endTime: string) {
  return { id, date, startTime, endTime }
}

describe('monthGrid', () => {
  it('2026 年 12 月：從 11/29（週日）到 1/2（週六），共 5 週', () => {
    const weeks = monthGrid('2026-12')
    expect(weeks).toHaveLength(5)
    expect(weeks[0][0]).toBe('2026-11-29')
    expect(weeks[0][2]).toBe('2026-12-01')
    expect(weeks.at(-1)?.at(-1)).toBe('2027-01-02')
    expect(weeks.every((week) => week.length === 7)).toBe(true)
  })

  it('跨年換月', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
  })

  it('月份格式檢查', () => {
    expect(isMonth('2026-12')).toBe(true)
    expect(isMonth('2026-13')).toBe(false)
    expect(isMonth('2026-1')).toBe(false)
  })
})

describe('時段分組（測試環境刻意在洛杉磯時區，仍以 API 的台北曆日為準）', () => {
  it('台北清晨的時段仍屬於當天，同日依開始時間排序', () => {
    const early = slot('a', '2026-12-20', '07:00', '08:00')
    const later = slot('b', '2026-12-20', '10:00', '11:00')
    const next = slot('c', '2026-12-21', '09:00', '10:00')
    expect(slotClock(early)).toEqual({ date: '2026-12-20', start: '07:00', end: '08:00' })
    const groups = groupSlotsByDate([next, later, early])
    expect([...groups.keys()]).toEqual(['2026-12-20', '2026-12-21'])
    expect(groups.get('2026-12-20')?.map((s) => s.id)).toEqual(['a', 'b'])
  })
})

describe('weeklyDates', () => {
  it('每隔 7 天', () => {
    expect(weeklyDates('2026-12-27', 3)).toEqual(['2026-12-27', '2027-01-03', '2027-01-10'])
  })
})

describe('月份與星期文字', () => {
  it('monthOf 取曆日所在月份；formatMonth 顯示為「2026 年 12 月」（月份不補零）', () => {
    expect(monthOf('2026-12-08')).toBe('2026-12')
    expect(formatMonth('2027-01')).toBe('2027 年 1 月')
  })

  it('weekdayLabel 以曆日計算星期，不受執行環境時區影響', () => {
    expect(weekdayLabel('2026-12-13')).toBe('週日')
    expect(weekdayLabel('2026-12-11')).toBe('週五')
  })
})
