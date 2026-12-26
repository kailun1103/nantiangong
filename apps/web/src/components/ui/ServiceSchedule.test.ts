import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServiceSchedule as Schedule } from '../../lib/public-content/types'
import ServiceSchedule from './ServiceSchedule'

/* 官網的節日說明、日期表與全年報名：順序、已過的日期、沒填的部分不顯示 */

beforeEach(() => {
  // 台北 2027-03-15 00:30
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-14T16:30:00Z') })
})
afterEach(() => {
  vi.useRealTimers()
})

const SCHEDULE: Schedule = {
  title: '丁未年 十個吉日',
  note: '全年避開農曆七月',
  groups: [
    { name: '麒麟日', audience: '主旺男', summary: '補文昌工作運', description: null, dates: ['2027-02-25', '2027-03-25', '2028-01-19'] },
    { name: '鳳凰日', audience: '主旺女', summary: null, description: null, dates: ['2027-03-15'] },
  ],
  annualSignup: '報了全年',
}

const render = (patch: Partial<Schedule> = {}, bookingHref: string | null = null) =>
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(ServiceSchedule, { schedule: { ...SCHEDULE, ...patch }, lineUrl: 'https://lin.ee/x', bookingHref }),
    ),
  )

/** 某一天的 <li> */
const day = (html: string, iso: string) => html.match(new RegExp(`<li[^>]*><time dateTime="${iso}".*?</li>`))?.[0] ?? ''

describe('ServiceSchedule', () => {
  it('依序顯示節日說明、日期表、全年報名', () => {
    const html = render()
    const order = ['補文昌工作運', '丁未年 十個吉日', '全年避開農曆七月', '2027-02-25', '全年報名', 'https://lin.ee/x', 'LINE 報名全年'].map((text) => html.indexOf(text))
    expect(order.every((position) => position >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('日期附星期；台北今天以前的標示已過，今天還不算；跨年的日期寫出年份', () => {
    const html = render()
    expect(day(html, '2027-02-25')).toContain('已過')
    expect(day(html, '2027-02-25')).toContain('（四）')
    expect(day(html, '2027-03-15')).not.toContain('已過')
    expect(day(html, '2027-03-25')).not.toContain('已過')
    expect(day(html, '2027-03-25')).not.toContain('2027/')
    expect(day(html, '2028-01-19')).toContain('2028/')
  })

  it('標題旁補上西元年；標題已經寫了就不重複', () => {
    expect(render()).toContain('2027 年</span>')
    expect(render({ title: '2027 丁未年' })).not.toContain('2027 年</span>')
  })

  it('開放線上預約時，全年報名旁多一個線上預約按鈕', () => {
    expect(render()).not.toContain('線上預約')
    expect(render({}, '/appointment?service=x')).toContain('href="/appointment?service=x"')
  })

  it('沒有日期時不顯示日期表，沒有全年報名說明時不顯示按鈕', () => {
    const html = render({ groups: SCHEDULE.groups.map((group) => ({ ...group, dates: [] })), annualSignup: null })
    expect(html).toContain('麒麟日')
    expect(html).not.toContain('丁未年')
    expect(html).not.toContain('LINE 報名全年')
  })
})
