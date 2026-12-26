import { describe, expect, it } from 'vitest'
import { formatDateLines, parseDateLines, yearOfDates } from './dateLines'

describe('parseDateLines', () => {
  it('整批貼上：每行一個，前後空白與空行略過，由早到晚且不重複', () => {
    const text = '\t\t3/25\n\t\t2/25\n\n 4/22 \n2/25'
    expect(parseDateLines(text, 2027)).toEqual({ dates: ['2027-02-25', '2027-03-25', '2027-04-22'], problems: [] })
  })

  it('接受頓號、逗號、全形數字、月日寫法與括號裡的星期', () => {
    expect(parseDateLines('2/25、３／２５，4.22（四） 6月1日 2028年1月19日 2027-12-22', 2027)).toEqual({
      dates: ['2027-02-25', '2027-03-25', '2027-04-22', '2027-06-01', '2027-12-22', '2028-01-19'],
      problems: [],
    })
  })

  it('不存在或看不懂的日期列為問題，不會換算成別天', () => {
    expect(parseDateLines('2/29 13/1 6 月初 5/16', 2027)).toEqual({ dates: ['2027-05-16'], problems: ['2/29', '13/1', '6', '月初'] })
    expect(parseDateLines('2/29', 2028)).toEqual({ dates: ['2028-02-29'], problems: [] })
  })
})

describe('formatDateLines、yearOfDates', () => {
  it('同年只寫月日，其他年份寫出西元年，再讀回來相同', () => {
    const dates = ['2027-02-25', '2028-01-19']
    const text = formatDateLines(dates, 2027)
    expect(text).toBe('2/25\n2028/1/19')
    expect(parseDateLines(text, 2027).dates).toEqual(dates)
  })

  it('年份取第一個日期；沒有日期時用預設', () => {
    expect(yearOfDates(['2028-01-19', '2027-02-25'], 2026)).toBe(2027)
    expect(yearOfDates([], 2026)).toBe(2026)
  })
})
