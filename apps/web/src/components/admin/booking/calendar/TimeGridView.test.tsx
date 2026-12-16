// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminSlot, InternalSchedule } from '../../../../hooks/admin/booking/types'
import { TimeGridView } from './TimeGridView'
import type { TimeGridViewProps } from './types'

afterEach(cleanup)

const TODAY = '2026-12-16'
const WEEK = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']

function slot(id: string, date: string, startTime: string, endTime: string, extra: Partial<AdminSlot> = {}): AdminSlot {
  return {
    id,
    date,
    startTime,
    endTime,
    startsAt: `${date}T01:00:00.000Z`,
    endsAt: `${date}T02:00:00.000Z`,
    capacity: 2,
    isOpen: true,
    internalNote: null,
    services: [
      { id: 'svc-a', code: 'BUYUN', name: '補運祭改' },
      { id: 'svc-b', code: 'MINGPAN', name: '命盤論事' },
    ],
    activeCount: 0,
    remaining: 2,
    appointmentCount: 0,
    timeLocked: false,
    deletable: true,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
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
  }
}

function renderGrid(props: Partial<TimeGridViewProps> = {}) {
  const handlers = {
    onPickDay: vi.fn(),
    onOpenSlot: vi.fn(),
    onOpenSchedule: vi.fn(),
    onTimeClick: vi.fn(),
  }
  const user = userEvent.setup()
  const view = render(
    <TimeGridView
      days={WEEK}
      today={TODAY}
      nowMinutes={10 * 60}
      slots={[]}
      schedules={[]}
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
  return { ...handlers, user, ...view }
}

/** 某天的時間欄（不是日期列的按鈕） */
function column(date: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[role="group"][data-day="${date}"]`)
  if (!el) throw new Error(`找不到 ${date} 的時間欄`)
  return el
}

/** 預覽框內每一段文字（窄欄的開始時間、寬欄的起訖與說明） */
const ghostText = (el: Element | null) => Array.from(el?.children ?? []).map((child) => child.textContent)

const hourLabels = () => Array.from(document.querySelectorAll('[data-hours] > span')).map((el) => el.textContent)

describe('TimeGridView 日期列', () => {
  it('週檢視七天：週幾與日期、今天標示，點日期呼叫 onPickDay', async () => {
    const { user, onPickDay } = renderGrid({ selectedDate: '2026-12-17' })
    const headers = WEEK.map((d) => screen.getByRole('button', { name: new RegExp(`^${d.slice(0, 4)}年12月${Number(d.slice(8))}日`) }))
    expect(headers).toHaveLength(7)
    expect(headers[0]?.textContent).toContain('週日')
    const today = screen.getByRole('button', { name: '2026年12月16日（三）（今天）' })
    expect(within(today).getByText('16').className).toContain('bg-vermilion')
    expect(screen.getByRole('button', { name: '2026年12月17日（四）' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(today)
    expect(onPickDay).toHaveBeenCalledWith('2026-12-16')
  })

  it('日檢視顯示完整日期，時段顯示服務簡稱與「剩 N 位」', () => {
    renderGrid({ days: ['2026-12-17'], slots: [slot('s1', '2026-12-17', '09:00', '10:00')] })
    expect(screen.getByText('12 月 17 日（四）')).toBeTruthy()
    const block = screen.getByRole('button', { name: '09:00–10:00，剩 2 位' })
    expect(block.textContent).toContain('剩 2 位')
    expect(block.textContent).toContain('補運・命盤')
    // 日檢視每小時 64px
    expect(block.style.top).toBe('129px')
    expect(block.style.height).toBe('62px')
  })

  it('複製模式在日期列標示來源與貼上結果', () => {
    renderGrid({
      panelMode: 'copy',
      copy: { sourceDate: '2026-12-16', targets: ['2026-12-17', '2026-12-18', '2026-12-19'] },
      preview: {
        kind: 'copy',
        sourceDate: '2026-12-16',
        targets: [
          { date: '2026-12-17', ok: 2, total: 2, items: [] },
          { date: '2026-12-18', ok: 1, total: 2, items: [] },
          { date: '2026-12-19', ok: 0, total: 2, items: [] },
        ],
      },
    })
    expect(within(screen.getByRole('button', { name: /^2026年12月16日/ })).getByText('來源')).toBeTruthy()
    expect(within(screen.getByRole('button', { name: /^2026年12月17日/ })).getByText('2 段')).toBeTruthy()
    expect(within(screen.getByRole('button', { name: /^2026年12月18日/ })).getByText('1 段，有重疊')).toBeTruthy()
    expect(within(screen.getByRole('button', { name: /^2026年12月19日/ })).getByText('重疊')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^2026年12月17日/ }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('TimeGridView 時段', () => {
  it('依起訖時間定位（週檢視每小時 48px，預設 07:00 起）', () => {
    renderGrid({ slots: [slot('s1', '2026-12-17', '09:00', '10:30')] })
    const block = within(column('2026-12-17')).getByRole('button', { name: '09:00–10:30，剩 2 位' })
    expect(block.style.top).toBe('97px')
    expect(block.style.height).toBe('70px')
    expect(block.textContent).toContain('剩 2')
    expect(hourLabels()[0]).toBe('07:00')
    expect(hourLabels().at(-1)).toBe('20:00')
  })

  it('有更早或更晚的時段、行程時，時間範圍往外擴到整點', () => {
    renderGrid({
      slots: [slot('s1', '2026-12-17', '06:30', '07:30')],
      schedules: [schedule('n1', '2026-12-18', '晚課', ['21:30', '22:15'])],
    })
    expect(hourLabels()[0]).toBe('06:00')
    expect(hourLabels().at(-1)).toBe('22:00')
    expect(screen.getByRole('button', { name: '06:30–07:30，剩 2 位' }).style.top).toBe('25px')
  })

  it('文字依欄寬取捨：窄欄只有開始時間，較寬才有起訖與剩餘，最寬才有服務簡稱', () => {
    renderGrid({ slots: [slot('s1', '2026-12-17', '09:00', '10:30')] })
    const col = column('2026-12-17')
    // 每一欄是 container，框內文字用 container query 依欄寬顯示
    expect(col.className).toContain('@container')
    const block = within(col).getByRole('button', { name: '09:00–10:30，剩 2 位' })
    const [start, range, remain, services] = Array.from(block.children)
    expect(start?.textContent).toBe('09:00')
    expect(start?.className).toContain('@min-[92px]:hidden')
    expect(range?.textContent).toBe('09:00–10:30')
    expect(range?.className).toContain('hidden @min-[92px]:block')
    expect(remain?.textContent).toBe('剩 2')
    expect(remain?.className).toContain('hidden @min-[92px]:block')
    expect(services?.textContent).toBe('補運・命盤')
    expect(services?.className).toContain('hidden @min-[120px]:block')
  })

  it('七欄平分寬度（不再固定 760px），只有極窄時才左右捲動', () => {
    renderGrid()
    const grid = screen.getByRole('group', { name: '週檢視' })
    expect(grid.className).toContain('min-w-[300px]')
    expect(grid.className).not.toContain('min-w-[760px]')
    expect(grid.firstElementChild?.getAttribute('style')).toContain('repeat(7, minmax(0, 1fr))')
  })

  it('已滿、關閉的樣式與文字', () => {
    renderGrid({
      slots: [
        slot('full', '2026-12-17', '09:00', '10:00', { activeCount: 2, remaining: 0 }),
        slot('closed', '2026-12-17', '10:00', '11:00', { isOpen: false }),
      ],
    })
    const full = screen.getByRole('button', { name: '09:00–10:00，已滿' })
    expect(full.dataset.tone).toBe('full')
    expect(full.className).toContain('text-vermilion-deep')
    expect(full.textContent).toContain('已滿')
    const closed = screen.getByRole('button', { name: '10:00–11:00，關閉' })
    expect(closed.dataset.tone).toBe('closed')
    expect(closed.className).toContain('border-dashed')
    expect(within(closed).getByText('10:00–11:00').className).toContain('line-through')
  })

  it('點時段開啟時段，不當成點空白時間；選取中的時段加外框', async () => {
    const { user, onOpenSlot, onTimeClick } = renderGrid({ slots: [slot('s1', '2026-12-17', '09:00', '10:00')], selectedSlotId: 's1' })
    const block = screen.getByRole('button', { name: '09:00–10:00，剩 2 位' })
    expect(block.className).toContain('outline-vermilion')
    await user.click(block)
    expect(onOpenSlot).toHaveBeenCalledWith('s1', '2026-12-17')
    expect(onTimeClick).not.toHaveBeenCalled()
  })
})

describe('TimeGridView 點空白時間', () => {
  it('以 30 分鐘為單位往前取整', () => {
    const { onTimeClick } = renderGrid()
    // 07:00 起，每小時 48px：100px → 09:05 → 09:00；130px → 09:42 → 09:30
    fireEvent.click(column('2026-12-17'), { clientY: 100 })
    fireEvent.click(column('2026-12-17'), { clientY: 130 })
    expect(onTimeClick.mock.calls).toEqual([
      ['2026-12-17', '09:00'],
      ['2026-12-17', '09:30'],
    ])
  })

  it('今天可以點，過去的日期不做任何事', () => {
    const { onTimeClick, onPickDay } = renderGrid()
    fireEvent.click(column('2026-12-15'), { clientY: 100 })
    expect(onTimeClick).not.toHaveBeenCalled()
    expect(onPickDay).not.toHaveBeenCalled()
    fireEvent.click(column(TODAY), { clientY: 600 })
    expect(onTimeClick).toHaveBeenCalledWith(TODAY, '19:30')
  })

  it('點在內部行程範圍內開啟行程（含整天行程與過去的日期）', () => {
    const { onOpenSchedule, onTimeClick } = renderGrid({
      schedules: [
        schedule('n1', '2026-12-17', '開會', ['09:00', '11:00']),
        schedule('n2', '2026-12-18', '外出', null),
        schedule('n3', '2026-12-14', '盤點', ['13:00', '14:00']),
      ],
    })
    const timed = column('2026-12-17').querySelector<HTMLElement>('[data-schedule-id="n1"]')!
    expect(timed.dataset.band).toBe('timed')
    expect(timed.style.top).toBe('96px')
    expect(timed.style.height).toBe('96px')
    fireEvent.click(timed)
    // 行程底色邊緣以外、但仍在行程時間內：同樣開啟行程
    fireEvent.click(column('2026-12-17'), { clientY: 150 })
    fireEvent.click(column('2026-12-18').querySelector<HTMLElement>('[data-band="all-day"]')!)
    fireEvent.click(column('2026-12-14').querySelector<HTMLElement>('[data-schedule-id="n3"]')!)
    expect(onOpenSchedule.mock.calls).toEqual([
      ['n1', '2026-12-17'],
      ['n1', '2026-12-17'],
      ['n2', '2026-12-18'],
      ['n3', '2026-12-14'],
    ])
    // 行程以外仍是點空白時間
    fireEvent.click(column('2026-12-17'), { clientY: 200 })
    expect(onTimeClick).toHaveBeenCalledWith('2026-12-17', '11:00')
  })

  it('複製模式下點欄（含時段、行程）一律選日期', async () => {
    const { user, onPickDay, onTimeClick, onOpenSlot, onOpenSchedule } = renderGrid({
      panelMode: 'copy',
      copy: { sourceDate: TODAY, targets: [] },
      slots: [slot('s1', '2026-12-18', '09:00', '10:00')],
      schedules: [schedule('n1', '2026-12-19', '開會', ['09:00', '11:00'])],
    })
    fireEvent.click(column('2026-12-17'), { clientY: 100 })
    await user.click(screen.getByRole('button', { name: '09:00–10:00，剩 2 位' }))
    fireEvent.click(column('2026-12-19').querySelector<HTMLElement>('[data-schedule-id="n1"]')!)
    expect(onPickDay.mock.calls).toEqual([['2026-12-17'], ['2026-12-18'], ['2026-12-19']])
    expect(onTimeClick).not.toHaveBeenCalled()
    expect(onOpenSlot).not.toHaveBeenCalled()
    expect(onOpenSchedule).not.toHaveBeenCalled()
  })
})

describe('TimeGridView 快速新增：點兩下（觸控長按）空白時間', () => {
  const touch = (x: number, y: number) => ({ pointerType: 'touch', pointerId: 3, clientX: x, clientY: y })

  it('帶日期、30 分鐘為單位的開始時間與游標位置；今天也可以', () => {
    const onQuickAdd = vi.fn()
    renderGrid({ onQuickAdd })
    // 07:00 起，每小時 48px：130px → 09:42 → 09:30
    fireEvent.doubleClick(column('2026-12-17'), { clientX: 400, clientY: 130 })
    fireEvent.doubleClick(column(TODAY), { clientX: 300, clientY: 600 })
    expect(onQuickAdd.mock.calls).toEqual([
      [{ date: '2026-12-17', startTime: '09:30', x: 400, y: 130 }],
      [{ date: TODAY, startTime: '19:30', x: 300, y: 600 }],
    ])
  })

  it('點在時段、行程範圍內、過去的日期或複製模式：不開選單', () => {
    const onQuickAdd = vi.fn()
    const props = {
      onQuickAdd,
      slots: [slot('s1', '2026-12-18', '09:00', '10:00')],
      schedules: [schedule('n1', '2026-12-17', '開會', ['09:00', '11:00'])],
    }
    const { rerender, onPickDay, onOpenSlot, onOpenSchedule, onTimeClick } = renderGrid(props)
    fireEvent.doubleClick(screen.getByRole('button', { name: '09:00–10:00，剩 2 位' }), { clientY: 110 })
    fireEvent.doubleClick(column('2026-12-17').querySelector<HTMLElement>('[data-schedule-id="n1"]')!, { clientY: 110 })
    fireEvent.doubleClick(column('2026-12-17'), { clientY: 150 })
    fireEvent.doubleClick(column('2026-12-15'), { clientY: 100 })
    rerender(
      <TimeGridView
        days={WEEK}
        today={TODAY}
        nowMinutes={600}
        selectedDate={null}
        selectedSlotId={null}
        selectedScheduleId={null}
        panelMode="copy"
        preview={null}
        copy={{ sourceDate: TODAY, targets: [] }}
        onPickDay={onPickDay}
        onOpenSlot={onOpenSlot}
        onOpenSchedule={onOpenSchedule}
        onTimeClick={onTimeClick}
        {...props}
      />,
    )
    fireEvent.doubleClick(column('2026-12-19'), { clientY: 100 })
    expect(onQuickAdd).not.toHaveBeenCalled()
  })

  it('點一下照舊：新增時段的時間', () => {
    const onQuickAdd = vi.fn()
    const { onTimeClick } = renderGrid({ onQuickAdd })
    fireEvent.click(column('2026-12-17'), { clientY: 100 })
    expect(onTimeClick.mock.calls).toEqual([['2026-12-17', '09:00']])
    expect(onQuickAdd).not.toHaveBeenCalled()
  })

  it('觸控長按 500ms 開選單；放開後的點一下與系統的長按選單都被攔下', () => {
    vi.useFakeTimers()
    try {
      const onQuickAdd = vi.fn()
      const { onTimeClick } = renderGrid({ onQuickAdd })
      const col = column('2026-12-17')
      fireEvent.pointerDown(col, touch(50, 130))
      act(() => vi.advanceTimersByTime(500))
      expect(onQuickAdd).toHaveBeenCalledWith({ date: '2026-12-17', startTime: '09:30', x: 50, y: 130 })
      const menu = createEvent.contextMenu(col)
      fireEvent(col, menu)
      expect(menu.defaultPrevented).toBe(true)
      fireEvent.pointerUp(col, touch(50, 130))
      fireEvent.click(col, { clientY: 130 })
      expect(onTimeClick).not.toHaveBeenCalled()
      // 沒有 click 跟著來時，過一會兒就不再攔
      fireEvent.pointerDown(col, touch(50, 130))
      act(() => vi.advanceTimersByTime(500))
      fireEvent.pointerUp(col, touch(50, 130))
      act(() => vi.advanceTimersByTime(1000))
      fireEvent.click(col, { clientY: 130 })
      expect(onTimeClick).toHaveBeenCalledWith('2026-12-17', '09:30')
    } finally {
      vi.useRealTimers()
    }
  })

  it('長按時段、行程或手指移動：不開選單', () => {
    vi.useFakeTimers()
    try {
      const onQuickAdd = vi.fn()
      renderGrid({
        onQuickAdd,
        slots: [slot('s1', '2026-12-18', '09:00', '10:00')],
        schedules: [schedule('n1', '2026-12-17', '開會', ['09:00', '11:00'])],
      })
      fireEvent.pointerDown(screen.getByRole('button', { name: '09:00–10:00，剩 2 位' }), touch(50, 110))
      act(() => vi.advanceTimersByTime(600))
      fireEvent.pointerUp(document.body, touch(50, 110))
      fireEvent.pointerDown(column('2026-12-17'), touch(50, 150))
      act(() => vi.advanceTimersByTime(600))
      fireEvent.pointerUp(document.body, touch(50, 150))
      fireEvent.pointerDown(column('2026-12-19'), touch(50, 150))
      fireEvent.pointerMove(column('2026-12-19'), touch(50, 175))
      act(() => vi.advanceTimersByTime(600))
      expect(onQuickAdd).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('TimeGridView 行程列', () => {
  it('列出整天與有時間的行程，點了開啟行程', async () => {
    const { user, onOpenSchedule } = renderGrid({
      schedules: [schedule('n1', '2026-12-17', '開會', ['09:00', '10:00']), schedule('n2', '2026-12-17', '外出', null)],
      selectedScheduleId: 'n1',
    })
    const chips = within(screen.getByRole('group', { name: '週檢視' }))
      .getAllByRole('button')
      .filter((b) => b.textContent?.includes('開會') || b.textContent?.includes('外出'))
    // 整天的排在前面
    expect(chips.map((c) => c.textContent)).toEqual(['內部行程，整天：外出', '內部行程，09:00–10:00：09:00 開會'])
    expect(chips[1]?.className).toContain('outline-vermilion')
    await user.click(chips[1]!)
    expect(onOpenSchedule).toHaveBeenCalledWith('n1', '2026-12-17')
  })
})

describe('TimeGridView 預覽', () => {
  it('新時段：在該時間畫虛線框', () => {
    renderGrid({ preview: { kind: 'slot', date: '2026-12-17', startTime: '13:00', endTime: '14:00' } })
    const ghost = column('2026-12-17').querySelector<HTMLElement>('[data-preview="new"]')!
    expect(ghostText(ghost)).toEqual(['13:00', '13:00–14:00', '新時段'])
    expect(ghost.style.top).toBe('289px')
  })

  it('修改時段時間：隱藏原本的時段；時間沒變則維持原樣', () => {
    const slots = [slot('s1', '2026-12-17', '09:00', '10:00')]
    const { rerender, onPickDay, onOpenSlot, onOpenSchedule, onTimeClick } = renderGrid({
      slots,
      preview: { kind: 'slot', date: '2026-12-18', startTime: '10:00', endTime: '11:00', slotId: 's1' },
    })
    expect(screen.queryByRole('button', { name: '09:00–10:00，剩 2 位' })).toBeNull()
    expect(ghostText(column('2026-12-18').querySelector('[data-preview="new"]'))).toEqual(['10:00', '10:00–11:00', '新時間'])
    rerender(
      <TimeGridView
        days={WEEK}
        today={TODAY}
        nowMinutes={600}
        slots={slots}
        schedules={[]}
        selectedDate={null}
        selectedSlotId="s1"
        selectedScheduleId={null}
        panelMode="slot"
        preview={{ kind: 'slot', date: '2026-12-17', startTime: '09:00', endTime: '10:00', slotId: 's1' }}
        copy={null}
        onPickDay={onPickDay}
        onOpenSlot={onOpenSlot}
        onOpenSchedule={onOpenSchedule}
        onTimeClick={onTimeClick}
      />,
    )
    expect(screen.getByRole('button', { name: '09:00–10:00，剩 2 位' })).toBeTruthy()
    expect(document.querySelector('[data-preview]')).toBeNull()
  })

  it('快速排一天：每段一個虛線框，不能建立的標示「重疊」', () => {
    renderGrid({
      preview: {
        kind: 'batch',
        date: '2026-12-17',
        items: [
          { startTime: '09:00', endTime: '10:00', ok: true },
          { startTime: '10:00', endTime: '11:00', ok: false },
        ],
      },
    })
    const col = column('2026-12-17')
    expect(ghostText(col.querySelector('[data-preview="new"]'))).toEqual(['09:00', '09:00–10:00'])
    expect(ghostText(col.querySelector('[data-preview="bad"]'))).toEqual(['10:00', '10:00–11:00', '重疊'])
  })

  it('複製：在目標日畫出要貼上的時段', () => {
    renderGrid({
      copy: { sourceDate: TODAY, targets: ['2026-12-18'] },
      preview: {
        kind: 'copy',
        sourceDate: TODAY,
        targets: [
          {
            date: '2026-12-18',
            ok: 1,
            total: 2,
            items: [
              { startTime: '09:00', endTime: '10:00', ok: true },
              { startTime: '10:00', endTime: '11:00', ok: false },
            ],
          },
        ],
      },
    })
    const col = column('2026-12-18')
    expect(ghostText(col.querySelector('[data-preview="ok"]'))).toEqual(['09:00', '09:00–10:00'])
    expect(ghostText(col.querySelector('[data-preview="bad"]'))).toEqual(['10:00', '10:00–11:00', '重疊'])
    expect(column('2026-12-17').querySelector('[data-preview]')).toBeNull()
  })

  it('內部行程：畫淡色預覽範圍；修改既有行程時隱藏原本的底色', () => {
    renderGrid({
      schedules: [schedule('n1', '2026-12-17', '開會', ['09:00', '10:00'])],
      preview: { kind: 'schedule', date: '2026-12-17', allDay: false, startTime: '15:00', endTime: '16:00', scheduleId: 'n1' },
    })
    const col = column('2026-12-17')
    const band = col.querySelector<HTMLElement>('[data-preview="schedule"]')!
    expect(band.textContent).toBe('15:00–16:00')
    expect(band.style.top).toBe('384px')
    expect(col.querySelector('[data-schedule-id="n1"]')).toBeNull()
  })
})

describe('TimeGridView 滑鼠提示與現在時間', () => {
  const hoverGhost = () => document.querySelector('[data-hover-ghost]')

  it('滑鼠移到空白時間顯示「＋ HH:MM」，離開後消失', () => {
    renderGrid()
    fireEvent.pointerMove(column('2026-12-17'), { clientY: 100, pointerType: 'mouse' })
    expect(hoverGhost()?.textContent).toBe('＋ 09:00')
    fireEvent.pointerLeave(column('2026-12-17'))
    expect(hoverGhost()).toBeNull()
  })

  it('過去的日期、快速排一天、複製模式、行程範圍內都不顯示', () => {
    const { rerender, onPickDay, onOpenSlot, onOpenSchedule, onTimeClick } = renderGrid({
      schedules: [schedule('n1', '2026-12-18', '開會', ['09:00', '11:00'])],
    })
    fireEvent.pointerMove(column('2026-12-15'), { clientY: 100, pointerType: 'mouse' })
    expect(hoverGhost()).toBeNull()
    fireEvent.pointerMove(column('2026-12-18'), { clientY: 100, pointerType: 'mouse' })
    expect(hoverGhost()).toBeNull()
    for (const panelMode of ['batch', 'copy'] as const) {
      rerender(
        <TimeGridView
          days={WEEK}
          today={TODAY}
          nowMinutes={600}
          slots={[]}
          schedules={[]}
          selectedDate={null}
          selectedSlotId={null}
          selectedScheduleId={null}
          panelMode={panelMode}
          preview={null}
          copy={null}
          onPickDay={onPickDay}
          onOpenSlot={onOpenSlot}
          onOpenSchedule={onOpenSchedule}
          onTimeClick={onTimeClick}
        />,
      )
      fireEvent.pointerMove(column('2026-12-17'), { clientY: 100, pointerType: 'mouse' })
      expect(hoverGhost()).toBeNull()
    }
  })

  it('今天的欄畫出現在時間的紅線', () => {
    renderGrid({ nowMinutes: 10 * 60 + 30 })
    const line = column(TODAY).querySelector<HTMLElement>('[data-now]')!
    expect(line.style.top).toBe('168px')
    expect(document.querySelectorAll('[data-now]')).toHaveLength(1)
  })
})
