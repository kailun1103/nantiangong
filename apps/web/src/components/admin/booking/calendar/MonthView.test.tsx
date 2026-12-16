// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminSlot, InternalSchedule } from '../../../../hooks/admin/booking/types'
import { MonthView } from './MonthView'
import type { MonthViewProps } from './types'

afterEach(cleanup)

const pad = (n: number) => String(n).padStart(2, '0')

function slot(id: string, date: string, startTime: string, extra: Partial<AdminSlot> = {}): AdminSlot {
  const hour = Number(startTime.slice(0, 2))
  return {
    id,
    date,
    startTime,
    endTime: `${pad(hour + 1)}:00`,
    startsAt: `${date}T${pad(hour - 8)}:00:00.000Z`,
    endsAt: `${date}T${pad(hour - 7)}:00:00.000Z`,
    capacity: 2,
    isOpen: true,
    internalNote: null,
    services: [{ id: 'svc-a', code: 'BUYUN', name: '補運祭改' }],
    activeCount: 0,
    remaining: 2,
    appointmentCount: 0,
    timeLocked: false,
    deletable: true,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  } as AdminSlot
}

function schedule(id: string, date: string, title: string, time: [string, string] | null): InternalSchedule {
  return {
    id,
    title,
    note: null,
    allDay: time === null,
    date,
    startTime: time ? time[0] : null,
    endTime: time ? time[1] : null,
    startsAt: `${date}T00:00:00.000Z`,
    endsAt: `${date}T01:00:00.000Z`,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  } as InternalSchedule
}

const SLOTS: AdminSlot[] = [
  // 12/17：3 段都開放，剩 1＋2＋0＝3 位
  slot('a1', '2026-12-17', '09:00', { activeCount: 1, remaining: 1 }),
  slot('a2', '2026-12-17', '10:00'),
  slot('a3', '2026-12-17', '11:00', { capacity: 1, activeCount: 1, remaining: 0 }),
  // 12/18：1 段關閉（它的名額不算），開放的剩 1 位
  slot('b1', '2026-12-18', '09:00', { isOpen: false, capacity: 5, remaining: 5 }),
  slot('b2', '2026-12-18', '10:00', { activeCount: 1, remaining: 1 }),
  slot('b3', '2026-12-18', '11:00', { activeCount: 2, remaining: 0 }),
  // 12/21：開放但都滿了
  slot('c1', '2026-12-21', '09:00', { activeCount: 2, remaining: 0 }),
  slot('c2', '2026-12-21', '10:00', { activeCount: 2, remaining: 0 }),
  // 12/22：全部關閉
  slot('d1', '2026-12-22', '09:00', { isOpen: false }),
  slot('d2', '2026-12-22', '10:00', { isOpen: false }),
  // 過去的日期
  slot('e1', '2026-12-10', '09:00'),
]

const SCHEDULES: InternalSchedule[] = [
  schedule('sc1', '2026-12-23', '道長外出', ['13:00', '15:00']),
  schedule('sc2', '2026-12-23', '法會籌備', null),
]

function renderMonth(props: Partial<MonthViewProps> = {}) {
  const handlers = {
    onPickDay: vi.fn(),
    onOpenSlot: vi.fn(),
    onOpenSchedule: vi.fn(),
    onAddSlot: vi.fn(),
  }
  const user = userEvent.setup()
  const { container } = render(
    <MonthView
      month="2026-12"
      today="2026-12-16"
      slots={SLOTS}
      schedules={SCHEDULES}
      selectedDate={null}
      selectedSlotId={null}
      selectedScheduleId={null}
      panelMode="none"
      preview={null}
      copy={null}
      {...handlers}
      {...props}
    />,
  )
  const cell = (date: string) => {
    const el = container.querySelector<HTMLElement>(`[data-date="${date}"]`)
    if (!el) throw new Error(`找不到 ${date} 的格子`)
    return el
  }
  return { user, cell, ...handlers }
}

const dayButtons = () => screen.getAllByRole('button', { name: /^\d+ 月 \d+ 日（.）/ })

describe('MonthView 月檢視', () => {
  it('以完整的週排列（週日起）；月外的日期變淡；今天的日期是紅圈', () => {
    const { cell } = renderMonth()
    expect(screen.getByRole('group', { name: '2026 年 12 月月曆' })).toBeTruthy()
    // 12/1 是週二：從 11/29（日）到 1/2（六），共 5 週
    const days = dayButtons()
    expect(days).toHaveLength(35)
    expect(days[0].textContent).toContain('11 月 29 日（日）')
    expect(days[34].textContent).toContain('1 月 2 日（六）')
    expect(cell('2026-11-29').className).toContain('text-ink-muted')
    expect(cell('2026-12-01').className).not.toContain('text-ink-muted')
    const today = screen.getByRole('button', { name: /^12 月 16 日（三）（今天）/ })
    expect(today.className).toContain('bg-vermilion')
    expect(screen.getByRole('button', { name: /^12 月 15 日（二），/ }).className).not.toContain('bg-vermilion')
  })

  it('日期按鈕的名稱是完整日期加當天摘要，不用 aria-label（WCAG 2.5.3）', () => {
    renderMonth()
    const dec17 = screen.getByRole('button', { name: '12 月 17 日（四），3 個時段，剩 3 位' })
    expect(dec17.hasAttribute('aria-label')).toBe(false)
    expect(dec17.querySelector('[aria-hidden="true"]')?.textContent).toBe('17')
    expect(screen.getByRole('button', { name: '12 月 18 日（五），3 個時段（1 個關閉），剩 1 位' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '12 月 21 日（一），2 個時段，已滿' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '12 月 22 日（二），2 個時段，全部關閉' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '12 月 19 日（六），沒有時段' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '12 月 23 日（三），沒有時段，2 個內部行程' })).toBeTruthy()
  })

  it('格內摘要：段數、部分關閉時加註，剩餘名額只算開放的時段；手機用短字', () => {
    const { cell } = renderMonth()
    const dec17 = within(cell('2026-12-17'))
    expect(dec17.getByText('3 段')).toBeTruthy()
    expect(dec17.getByText('剩 3 位').parentElement?.classList.contains('text-ink')).toBe(true)
    expect(dec17.getByText('剩3')).toBeTruthy()

    const dec18 = within(cell('2026-12-18'))
    expect(dec18.getByText('3 段（1 段關閉）')).toBeTruthy()
    expect(dec18.getByText('剩 1 位')).toBeTruthy()

    const dec21 = within(cell('2026-12-21'))
    expect(dec21.getByText('2 段')).toBeTruthy()
    expect(dec21.getByText('已滿').parentElement?.classList.contains('text-vermilion-deep')).toBe(true)
    expect(dec21.getByText('滿')).toBeTruthy()

    // 全部關閉：第一行不加「（2 段關閉）」，第二行灰色「關閉」
    const dec22 = within(cell('2026-12-22'))
    expect(dec22.getByText('2 段')).toBeTruthy()
    expect(dec22.queryByText(/段關閉/)).toBeNull()
    const closed = dec22.getAllByText('關閉')
    expect(closed).toHaveLength(2)
    expect(closed[0].parentElement?.classList.contains('text-ink-muted')).toBe(true)

    // 沒有時段的日子不顯示摘要；摘要只給眼睛看（名稱已包含）
    expect(within(cell('2026-12-19')).queryByText(/^\d+ 段/)).toBeNull()
    expect(dec17.getByText('3 段').closest('[aria-hidden="true"]')).toBeTruthy()
  })

  it('「＋」在這天新增時段：過去的日期沒有；按下不會同時選取日期', async () => {
    const { user, onAddSlot, onPickDay } = renderMonth()
    expect(screen.getByRole('button', { name: '在 12 月 16 日（三） 新增時段' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /在 12 月 15 日.*新增時段/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /在 11 月 29 日.*新增時段/ })).toBeNull()
    expect(screen.getByRole('button', { name: /在 1 月 2 日.*新增時段/ })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '在 12 月 17 日（四） 新增時段' }))
    expect(onAddSlot).toHaveBeenCalledWith('2026-12-17')
    expect(onPickDay).not.toHaveBeenCalled()
  })

  it('內部行程：整天的排前面只顯示標題，其他顯示開始時間；點了開啟行程', async () => {
    const { user, cell, onOpenSchedule, onPickDay } = renderMonth({ selectedScheduleId: 'sc1' })
    const chips = within(cell('2026-12-23')).getAllByRole('button', { name: /^內部行程：/ })
    expect(chips.map((chip) => chip.textContent)).toEqual(['內部行程：法會籌備', '內部行程：13:00 道長外出'])
    expect(chips[1].getAttribute('title')).toBe('內部行程：道長外出（13:00–15:00）')
    expect(chips[1].className).toContain('outline-1')
    expect(chips[0].className).not.toContain('outline-1')
    await user.click(chips[1])
    expect(onOpenSchedule).toHaveBeenCalledWith('sc1', '2026-12-23')
    expect(onPickDay).not.toHaveBeenCalled()
    // 圖例只有內部行程
    expect(screen.getByText('內部行程').tagName).toBe('P')
  })

  it('點格子任何地方、或用鍵盤按日期按鈕，都選取這天（只呼叫一次）', async () => {
    const { user, cell, onPickDay } = renderMonth()
    await user.click(within(cell('2026-12-18')).getByText('剩 1 位'))
    expect(onPickDay.mock.calls).toEqual([['2026-12-18']])
    await user.click(screen.getByRole('button', { name: /^12 月 20 日/ }))
    expect(onPickDay.mock.calls).toEqual([['2026-12-18'], ['2026-12-20']])
    screen.getByRole('button', { name: /^12 月 21 日/ }).focus()
    await user.keyboard('{Enter}')
    expect(onPickDay).toHaveBeenLastCalledWith('2026-12-21')
  })

  it('選取的日期加框並以 aria-pressed 標示', () => {
    const { cell } = renderMonth({ selectedDate: '2026-12-17' })
    expect(screen.getByRole('button', { name: /^12 月 17 日/ }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: /^12 月 18 日/ }).getAttribute('aria-pressed')).toBe('false')
    expect(cell('2026-12-17').className).toContain('outline-vermilion')
    expect(cell('2026-12-18').className).not.toContain('outline-vermilion')
  })

  it('預覽：新時段顯示虛線「HH:MM 新時段」；快速排一天顯示可以建立的段數', () => {
    renderMonth({ preview: { kind: 'slot', date: '2026-12-17', startTime: '14:00', endTime: '15:00' } })
    expect(screen.getByText('14:00 新時段').closest('[data-date]')?.getAttribute('data-date')).toBe('2026-12-17')
    cleanup()

    const items = ['09:00', '10:00', '11:00', '12:00'].map((startTime, i) => ({ startTime, endTime: `${pad(10 + i)}:00`, ok: i !== 1 }))
    renderMonth({ preview: { kind: 'batch', date: '2026-12-24', items } })
    expect(screen.getByText('新增 3 段').closest('[data-date]')?.getAttribute('data-date')).toBe('2026-12-24')
    cleanup()

    // 全部都不能建立時不顯示
    renderMonth({ preview: { kind: 'batch', date: '2026-12-24', items: items.map((item) => ({ ...item, ok: false })) } })
    expect(screen.queryByText(/^新增 \d+ 段$/)).toBeNull()
  })

  it('預覽：編輯既有時段時，該日格子改成虛線框', () => {
    const { cell } = renderMonth({
      selectedDate: '2026-12-17',
      preview: { kind: 'slot', date: '2026-12-18', startTime: '13:00', endTime: '14:00', slotId: 'a1' },
    })
    expect(cell('2026-12-18').className).toContain('outline-dashed')
    expect(cell('2026-12-17').className).not.toContain('outline-dashed')
    expect(screen.queryByText(/新時段/)).toBeNull()
  })

  describe('複製模式', () => {
    const copy = { sourceDate: '2026-12-17', targets: ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-24'] }
    const preview = {
      kind: 'copy' as const,
      sourceDate: '2026-12-17',
      targets: [
        { date: '2026-12-18', ok: 3, total: 3, items: [] },
        { date: '2026-12-21', ok: 2, total: 3, items: [] },
        { date: '2026-12-22', ok: 0, total: 3, items: [] },
      ],
    }

    it('來源與目標加上標記：N 段／N 段，有重疊／重疊；還沒有預覽時「已選」', () => {
      const { cell } = renderMonth({ copy, preview, panelMode: 'copy', selectedDate: '2026-12-17' })
      expect(within(cell('2026-12-17')).getByText('來源')).toBeTruthy()
      expect(cell('2026-12-17').className).toContain('outline-dashed')
      // 複製模式下不顯示一般的選取框
      expect(cell('2026-12-17').className).not.toContain('bg-[#fbf3f1]')
      expect(within(cell('2026-12-18')).getByText('3 段')).toBeTruthy()
      expect(within(cell('2026-12-21')).getByText('2 段，有重疊')).toBeTruthy()
      expect(within(cell('2026-12-22')).getByText('重疊')).toBeTruthy()
      expect(within(cell('2026-12-24')).getByText('已選')).toBeTruthy()
      expect(cell('2026-12-18').className).toContain('bg-[#fff6f4]')
      expect(within(cell('2026-12-19')).queryByText(/^(\d+ 段.*|重疊|已選|來源)$/)).toBeNull()

      expect(screen.getByRole('button', { name: /^12 月 17 日.*，複製來源$/ }).getAttribute('aria-pressed')).toBe('false')
      expect(screen.getByRole('button', { name: /^12 月 18 日.*，已選，3 段$/ }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByRole('button', { name: /^12 月 24 日.*，已選$/ }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByRole('button', { name: /^12 月 19 日/ }).getAttribute('aria-pressed')).toBe('false')
    })

    it('點兩下、長按都不開快速新增選單', () => {
      vi.useFakeTimers()
      try {
        const onQuickAdd = vi.fn()
        const { cell } = renderMonth({ copy, preview, panelMode: 'copy', onQuickAdd })
        fireEvent.doubleClick(cell('2026-12-19'), { clientX: 10, clientY: 20 })
        fireEvent.pointerDown(cell('2026-12-19'), { pointerType: 'touch', pointerId: 1, clientX: 10, clientY: 20 })
        act(() => vi.advanceTimersByTime(800))
        expect(onQuickAdd).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })

    it('不顯示「＋」；過去的日期游標為不可選；點格子任何地方（含行程）都是選取這天', async () => {
      const { user, cell, onPickDay, onOpenSchedule } = renderMonth({ copy, preview, panelMode: 'copy' })
      expect(screen.queryAllByRole('button', { name: /新增時段/ })).toHaveLength(0)
      expect(cell('2026-12-10').className).toContain('cursor-not-allowed')
      expect(cell('2026-12-19').className).toContain('cursor-copy')
      expect(cell('2026-12-18').className).not.toContain('cursor-not-allowed')

      expect(screen.queryByRole('button', { name: /^內部行程：/ })).toBeNull()
      await user.click(screen.getByText('13:00 道長外出'))
      await user.click(within(cell('2026-12-21')).getByText('2 段，有重疊'))
      await user.click(screen.getByRole('button', { name: /^12 月 10 日/ }))
      expect(onPickDay.mock.calls).toEqual([['2026-12-23'], ['2026-12-21'], ['2026-12-10']])
      expect(onOpenSchedule).not.toHaveBeenCalled()
    })
  })

  describe('快速新增：點兩下（觸控長按）格子空白處', () => {
    const touch = (x: number, y: number) => ({ pointerType: 'touch', pointerId: 7, clientX: x, clientY: y })

    it('點兩下格子空白處（含摘要文字）：帶日期與游標位置；今天也可以', () => {
      const onQuickAdd = vi.fn()
      const { cell } = renderMonth({ onQuickAdd })
      fireEvent.doubleClick(cell('2026-12-19'), { clientX: 300, clientY: 240 })
      fireEvent.doubleClick(within(cell('2026-12-18')).getByText('剩 1 位'), { clientX: 250, clientY: 260 })
      fireEvent.doubleClick(cell('2026-12-16'), { clientX: 5, clientY: 6 })
      expect(onQuickAdd.mock.calls).toEqual([
        [{ date: '2026-12-19', x: 300, y: 240 }],
        [{ date: '2026-12-18', x: 250, y: 260 }],
        [{ date: '2026-12-16', x: 5, y: 6 }],
      ])
    })

    it('點在日期、「＋」、行程上，或過去的日期：不開選單', () => {
      const onQuickAdd = vi.fn()
      const { cell } = renderMonth({ onQuickAdd })
      fireEvent.doubleClick(screen.getByRole('button', { name: /^12 月 19 日/ }))
      fireEvent.doubleClick(screen.getByRole('button', { name: '在 12 月 19 日（六） 新增時段' }))
      fireEvent.doubleClick(within(cell('2026-12-23')).getByTitle('內部行程：法會籌備（整天）'))
      fireEvent.doubleClick(within(cell('2026-12-23')).getByText('13:00 道長外出'))
      fireEvent.doubleClick(cell('2026-12-10'))
      fireEvent.doubleClick(cell('2026-12-15'))
      expect(onQuickAdd).not.toHaveBeenCalled()
    })

    it('點一下照舊只選取這天', async () => {
      const onQuickAdd = vi.fn()
      const { user, cell, onPickDay } = renderMonth({ onQuickAdd })
      await user.click(cell('2026-12-19'))
      expect(onPickDay.mock.calls).toEqual([['2026-12-19']])
      expect(onQuickAdd).not.toHaveBeenCalled()
    })

    describe('觸控長按', () => {
      it('按住 500ms 開選單；系統的長按選單與放開後的點一下都被攔下，之後點一下照常', () => {
        vi.useFakeTimers()
        try {
          const onQuickAdd = vi.fn()
          const { cell, onPickDay } = renderMonth({ onQuickAdd })
          const target = within(cell('2026-12-18')).getByText('剩 1 位')
          fireEvent.pointerDown(target, touch(120, 200))
          act(() => vi.advanceTimersByTime(499))
          expect(onQuickAdd).not.toHaveBeenCalled()
          act(() => vi.advanceTimersByTime(1))
          expect(onQuickAdd).toHaveBeenCalledWith({ date: '2026-12-18', x: 120, y: 200 })

          const menu = createEvent.contextMenu(target)
          fireEvent(target, menu)
          expect(menu.defaultPrevented).toBe(true)
          fireEvent.pointerUp(target, touch(120, 200))
          fireEvent.click(target)
          expect(onPickDay).not.toHaveBeenCalled()

          fireEvent.click(target)
          expect(onPickDay).toHaveBeenCalledWith('2026-12-18')
          expect(onQuickAdd).toHaveBeenCalledTimes(1)
        } finally {
          vi.useRealTimers()
        }
      })

      it('手指小幅晃動（10px 以內）仍算長按', () => {
        vi.useFakeTimers()
        try {
          const onQuickAdd = vi.fn()
          const { cell } = renderMonth({ onQuickAdd })
          fireEvent.pointerDown(cell('2026-12-19'), touch(100, 100))
          fireEvent.pointerMove(cell('2026-12-19'), touch(104, 106))
          act(() => vi.advanceTimersByTime(500))
          expect(onQuickAdd).toHaveBeenCalledWith({ date: '2026-12-19', x: 100, y: 100 })
        } finally {
          vi.useRealTimers()
        }
      })

      it('系統先送出長按選單（Android）時立即開選單，不出現系統選單', () => {
        vi.useFakeTimers()
        try {
          const onQuickAdd = vi.fn()
          const { cell } = renderMonth({ onQuickAdd })
          fireEvent.pointerDown(cell('2026-12-19'), touch(40, 50))
          act(() => vi.advanceTimersByTime(350))
          const menu = createEvent.contextMenu(cell('2026-12-19'))
          fireEvent(cell('2026-12-19'), menu)
          expect(menu.defaultPrevented).toBe(true)
          expect(onQuickAdd).toHaveBeenCalledWith({ date: '2026-12-19', x: 40, y: 50 })
          act(() => vi.advanceTimersByTime(500))
          expect(onQuickAdd).toHaveBeenCalledTimes(1)
        } finally {
          vi.useRealTimers()
        }
      })

      it('手指移動（捲動）、提早放開、滑鼠按住、按在按鈕上或過去的日期：不算長按，點一下照常', () => {
        vi.useFakeTimers()
        try {
          const onQuickAdd = vi.fn()
          const { cell, onPickDay } = renderMonth({ onQuickAdd })
          // 移動超過 10px
          fireEvent.pointerDown(cell('2026-12-19'), touch(100, 100))
          fireEvent.pointerMove(cell('2026-12-19'), touch(100, 115))
          act(() => vi.advanceTimersByTime(600))
          fireEvent.pointerUp(cell('2026-12-19'), touch(100, 115))
          fireEvent.click(cell('2026-12-19'))
          expect(onPickDay).toHaveBeenCalledTimes(1)
          // 提早放開
          fireEvent.pointerDown(cell('2026-12-19'), touch(100, 100))
          act(() => vi.advanceTimersByTime(300))
          fireEvent.pointerCancel(cell('2026-12-19'), touch(100, 100))
          act(() => vi.advanceTimersByTime(600))
          // 滑鼠
          fireEvent.pointerDown(cell('2026-12-19'), { pointerType: 'mouse', pointerId: 1, clientX: 100, clientY: 100 })
          act(() => vi.advanceTimersByTime(600))
          // 日期按鈕、過去的日期
          fireEvent.pointerDown(screen.getByRole('button', { name: /^12 月 19 日/ }), touch(100, 100))
          act(() => vi.advanceTimersByTime(600))
          fireEvent.pointerUp(document.body, touch(100, 100))
          fireEvent.pointerDown(cell('2026-12-10'), touch(100, 100))
          act(() => vi.advanceTimersByTime(600))
          expect(onQuickAdd).not.toHaveBeenCalled()
        } finally {
          vi.useRealTimers()
        }
      })
    })
  })
})
