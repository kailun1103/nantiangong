// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminSlot } from '../../../hooks/admin/booking/types'
import SlotCalendar from './SlotCalendar'

afterEach(cleanup)

function slot(id: string, date: string, startTime: string, extra: Partial<AdminSlot> = {}): AdminSlot {
  const hour = Number(startTime.slice(0, 2))
  return {
    id,
    date,
    startTime,
    endTime: `${String(hour + 1).padStart(2, '0')}:00`,
    startsAt: `${date}T${String(hour - 8).padStart(2, '0')}:00:00.000Z`,
    endsAt: `${date}T${String(hour - 7).padStart(2, '0')}:00:00.000Z`,
    capacity: 2,
    isOpen: true,
    internalNote: null,
    services: [{ id: 'svc-a', code: 'BUYUN', name: '補運祭改' }],
    activeCount: 0,
    remaining: 2,
    appointmentCount: 0,
    timeLocked: false,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
}

const SLOTS: AdminSlot[] = [
  slot('s1', '2026-12-20', '11:00', { activeCount: 1 }),
  slot('s2', '2026-12-20', '10:00', { isOpen: false, capacity: 1 }),
  ...['09:00', '10:00', '11:00', '13:00', '14:00'].map((time, i) => slot(`m${i}`, '2026-12-23', time, { activeCount: 2 })),
]

function renderCalendar(props: Partial<Parameters<typeof SlotCalendar>[0]> = {}) {
  const onMonthChange = vi.fn()
  const onSelectDay = vi.fn()
  const user = userEvent.setup()
  render(
    <SlotCalendar month="2026-12" today="2026-12-12" slots={SLOTS} selectedDay="2026-12-20" onMonthChange={onMonthChange} onSelectDay={onSelectDay} {...props} />,
  )
  return { user, onMonthChange, onSelectDay }
}

const grid = () => screen.getByRole('group', { name: '2026 年 12 月月曆' })

describe('SlotCalendar 月曆', () => {
  it('以完整的週排列（週日起），每天一個按鈕', () => {
    renderCalendar()
    expect(screen.getByRole('heading', { name: '2026 年 12 月' })).toBeTruthy()
    const days = within(grid()).getAllByRole('button')
    // 12/1 是週二：從 11/29（日）開始，到 1/2（六）結束，共 5 週
    expect(days).toHaveLength(35)
    expect(days[0]).toBe(screen.getByRole('button', { name: /^2026年11月29日（日），/ }))
    expect(days[34]).toBe(screen.getByRole('button', { name: /^2027年1月2日（六），/ }))
  })

  it('名稱由格內文字組成、不用 aria-label 取代畫面文字（WCAG 2.5.3）；格內簡寫對輔助科技隱藏', () => {
    renderCalendar()
    const dec20 = screen.getByRole('button', { name: /^2026年12月20日/ })
    expect(dec20.hasAttribute('aria-label')).toBe(false)
    // 看得到的日期數字「20」包含在可讀名稱「2026年12月20日…」裡
    const visible = Array.from(dec20.querySelectorAll('[aria-hidden="true"]'))
    expect(visible[0].textContent).toBe('20')
    // 時段簡寫（10:00 0/1）只給眼睛看，不重複朗讀
    expect(visible.some((el) => el.textContent?.includes('10:00 0/1'))).toBe(true)
  })

  it('每天的名稱說明時段數、關閉數與已預約／名額；今天另外標示', () => {
    renderCalendar()
    expect(screen.getByRole('button', { name: '2026年12月20日（日），2 個時段（1 個關閉），已預約 1／3' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '2026年12月23日（三），5 個時段，已預約 10／10' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '2026年12月12日（六）（今天），沒有時段' })).toBeTruthy()
  })

  it('格內依開始時間排列，最多列 4 段，其餘以「另 N 段」表示', () => {
    renderCalendar()
    const dec20 = screen.getByRole('button', { name: /^2026年12月20日/ })
    expect(dec20.textContent).toContain('10:00 0/1')
    expect(dec20.textContent?.indexOf('10:00')).toBeLessThan(dec20.textContent?.indexOf('11:00') ?? -1)
    const dec23 = screen.getByRole('button', { name: /^2026年12月23日/ })
    expect(dec23.textContent).toContain('另 1 段')
    expect(dec23.textContent).not.toContain('14:00')
  })

  it('目前選取的日期以 aria-pressed 標示；點日期回傳該日', async () => {
    const { user, onSelectDay } = renderCalendar()
    expect(screen.getByRole('button', { name: /^2026年12月20日/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /^2026年12月21日/ }).getAttribute('aria-pressed')).toBe('false')
    await user.click(screen.getByRole('button', { name: /^2026年12月23日/ }))
    expect(onSelectDay).toHaveBeenCalledWith('2026-12-23')
  })

  it('鍵盤可用 Tab 移到日期並以 Enter／空白鍵選取', async () => {
    const { user, onSelectDay } = renderCalendar()
    screen.getByRole('button', { name: /^2026年12月20日/ }).focus()
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^2026年12月21日/ }))
    await user.keyboard('{Enter}')
    await user.tab()
    await user.keyboard(' ')
    expect(onSelectDay.mock.calls).toEqual([['2026-12-21'], ['2026-12-22']])
  })

  it('切換月份：跨年計算正確；不在本月時才顯示「回到本月」', async () => {
    const { user, onMonthChange } = renderCalendar({ month: '2027-01', selectedDay: '' })
    expect(screen.getByRole('heading', { name: '2027 年 1 月' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '上個月' }))
    await user.click(screen.getByRole('button', { name: '下個月' }))
    await user.click(screen.getByRole('button', { name: '回到本月' }))
    expect(onMonthChange.mock.calls).toEqual([['2026-12'], ['2027-02'], ['2026-12']])
    cleanup()
    renderCalendar()
    expect(screen.queryByRole('button', { name: '回到本月' })).toBeNull()
  })
})
