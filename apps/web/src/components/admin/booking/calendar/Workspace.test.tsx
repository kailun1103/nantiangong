// @vitest-environment happy-dom
import { Link, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../../lib/api/errors'
import { fetchBookingServices, fetchInternalSchedules, fetchSlot, fetchSlots } from '../../../../hooks/admin/booking/api'
import type { AdminSlot, AdminSlotDetail } from '../../../../hooks/admin/booking/types'
import { renderWithProviders } from '../../../../test-support/render'
import { hasUnsavedChanges } from '../../ui/useUnsavedChangesPrompt'
import type { ListViewProps, MonthViewProps, PanelHost, PanelState, TimeGridViewProps } from './types'
import { Workspace } from './Workspace'

/*
 * 行事曆工作區本身：網址狀態、面板切換與未儲存確認、提示與復原、複製模式、舊網址。
 * 日曆檢視與各面板由各自的測試負責，這裡換成最小的替身，只檢查工作區傳給它們的資料與回呼。
 */

vi.mock('../../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/admin/booking/api')>()),
  fetchBookingServices: vi.fn(),
  fetchSlots: vi.fn(),
  fetchSlot: vi.fn(),
  fetchInternalSchedules: vi.fn(),
}))

vi.mock('./MonthView', () => ({ MonthView: (props: MonthViewProps) => <MonthStub {...props} /> }))
vi.mock('./TimeGridView', () => ({ TimeGridView: (props: TimeGridViewProps) => <TimeGridStub {...props} /> }))
vi.mock('./ListView', () => ({ ListView: (props: ListViewProps) => <ListStub {...props} /> }))
vi.mock('./DayPanel', () => ({ DayPanel: (props: { host: PanelHost; state: PanelState; serviceId: string | null }) => <PanelStub {...props} /> }))
vi.mock('./SlotEditorPanel', () => ({ SlotEditorPanel: (props: { host: PanelHost; state: PanelState }) => <PanelStub {...props} /> }))
vi.mock('./BatchPanel', () => ({ BatchPanel: (props: { host: PanelHost; state: PanelState }) => <PanelStub {...props} /> }))
vi.mock('./SchedulePanel', () => ({ SchedulePanel: (props: { host: PanelHost; state: PanelState }) => <PanelStub {...props} /> }))
vi.mock('./CopyDayPanel', () => ({
  CopyDayPanel: (props: { host: PanelHost; state: PanelState; targets: string[] }) => <PanelStub {...props} extra={`貼到 ${props.targets.join(',')}`} />,
}))

const undoMock = vi.fn<() => Promise<void>>()

function MonthStub(props: MonthViewProps) {
  return (
    <div data-testid="month-view" data-month={props.month} data-selected={props.selectedDate ?? ''}>
      <p>時段 {props.slots.map((s) => s.id).join(',')}</p>
      {['2026-12-10', '2026-12-16', '2026-12-18', '2026-12-20', '2027-01-02'].map((d) => (
        <button key={d} type="button" onClick={() => props.onPickDay(d)}>
          日 {d}
        </button>
      ))}
      <button type="button" onClick={() => props.onAddSlot('2026-12-20')}>
        ＋ 2026-12-20
      </button>
      <button type="button" onClick={() => props.onOpenSlot('s-1', '2026-12-20')}>
        時段 s-1
      </button>
      {['2026-12-20', '2026-12-10'].map((d) => (
        <button key={d} type="button" onClick={() => props.onQuickAdd?.({ date: d, x: 300, y: 200 })}>
          點兩下 {d}
        </button>
      ))}
    </div>
  )
}

function ListStub(props: ListViewProps) {
  return (
    <>
      <ul data-testid="list-view">
        {props.slots.map((s) => (
          <li key={s.id}>{s.id}</li>
        ))}
      </ul>
      {props.slots.map((s) => (
        <button key={s.id} type="button" onClick={() => props.onOpenSlot(s.id, s.date)}>
          編輯 {s.id}
        </button>
      ))}
    </>
  )
}

function TimeGridStub(props: TimeGridViewProps) {
  return (
    <div data-testid="time-grid" data-days={props.days.join(',')}>
      <button type="button" onClick={() => props.onTimeClick('2026-12-20', '10:30')}>
        空白 2026-12-20 10:30
      </button>
      <button type="button" onClick={() => props.onQuickAdd?.({ date: '2026-12-20', startTime: '10:30', x: 300, y: 200 })}>
        點兩下 2026-12-20 10:30
      </button>
    </div>
  )
}

function PanelStub({ host, state, serviceId, extra }: { host: PanelHost; state: PanelState; serviceId?: string | null; extra?: string }) {
  const times = state.mode === 'new' && state.startTime ? ` ${state.startTime}–${state.endTime}` : ''
  const id = state.mode === 'slot' ? ` ${state.slotId}` : ''
  return (
    <div>
      <h2 tabIndex={-1}>
        面板 {state.mode} {state.mode !== 'none' ? state.date : ''}
        {id}
        {times}
      </h2>
      {serviceId !== undefined && <p>篩選 {serviceId ?? '全部'}</p>}
      {extra && <p>{extra}</p>}
      <button type="button" onClick={() => host.setDirty(true)}>
        改了
      </button>
      <button
        type="button"
        onClick={() => {
          host.setDirty(false)
          host.open({ mode: 'day', date: '2026-12-18' })
        }}
      >
        儲存後回到 12/18
      </button>
      <button type="button" onClick={() => host.notify('已關閉 12/17（四） 09:00–10:00（2 筆預約保留）', { undo: undoMock })}>
        關閉一段
      </button>
      <button type="button" onClick={() => host.close()}>
        關閉面板
      </button>
      <button type="button" onClick={() => host.open({ mode: 'copy', date: '2026-12-20' })}>
        複製這一天
      </button>
    </div>
  )
}

function slot(id: string, date: string, startTime: string, endTime: string, serviceIds: string[] = ['svc-a']): AdminSlot {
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
    services: serviceIds.map((sid) => ({ id: sid, code: sid, name: sid })),
    activeCount: 0,
    remaining: 2,
    appointmentCount: 0,
    timeLocked: false,
    deletable: true,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
}

const SLOTS = [slot('s-1', '2026-12-20', '09:00', '10:00'), slot('s-2', '2026-12-20', '11:00', '12:00', ['svc-b'])]

function stubMedia({ desktop = true, narrow = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('min-width: 1024px') ? desktop : query.includes('max-width: 699px') ? narrow : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

function Page() {
  const location = useLocation()
  return (
    <>
      <Workspace />
      <output data-testid="search">{location.search}</output>
      <Link to="/admin/slots">側欄的時段設定</Link>
    </>
  )
}

function renderWorkspace(search = '') {
  return renderWithProviders(Page, { path: '/admin/slots', initialEntry: `/admin/slots${search}` })
}

const search = () => screen.getByTestId('search').textContent ?? ''
/** 網址參數（不管順序） */
const params = () => Object.fromEntries(new URLSearchParams(search()))
/** 工具列標題：[手機短標題, 一般標題]（兩個都在 DOM，以 CSS 切換） */
const rangeTitles = () => Array.from(document.querySelectorAll('[data-workspace-toolbar] h2 > span')).map((el) => el.textContent)
const panelTitle = () => within(screen.getByRole('complementary', { name: '時段編輯區' })).getByRole('heading', { level: 2 })

beforeEach(() => {
  // 台北今天 2026-12-16（三）10:00；只替換 Date，計時器照常運作
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T02:00:00.000Z'))
  stubMedia()
  vi.mocked(fetchBookingServices).mockResolvedValue([
    { id: 'svc-a', name: '補運祭改' },
    { id: 'svc-b', name: '命盤論事' },
  ] as Awaited<ReturnType<typeof fetchBookingServices>>)
  vi.mocked(fetchSlots).mockResolvedValue(SLOTS)
  vi.mocked(fetchInternalSchedules).mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.mocked(fetchBookingServices).mockReset()
  vi.mocked(fetchSlots).mockReset()
  vi.mocked(fetchSlot).mockReset()
  vi.mocked(fetchInternalSchedules).mockReset()
  undoMock.mockReset()
})

describe('Workspace 版面與網址', () => {
  it('桌面預設：月曆、右側顯示今天；取得月曆範圍的時段與內部行程', async () => {
    renderWorkspace()
    expect(await screen.findByTestId('month-view')).toBeTruthy()
    expect(rangeTitles()).toEqual(['2026 年 12 月', '2026 年 12 月'])
    expect(panelTitle().textContent).toBe('面板 day 2026-12-16')
    expect(fetchSlots).toHaveBeenCalledWith({ from: '2026-11-29', to: '2027-01-02' }, expect.anything())
    expect(fetchInternalSchedules).toHaveBeenCalledWith({ from: '2026-11-29', to: '2027-01-02' }, expect.anything())
  })

  it('窄螢幕預設日檢視、沒有面板（下方編輯區收起且不可操作）', async () => {
    stubMedia({ desktop: false, narrow: true })
    renderWorkspace()
    expect((await screen.findByTestId('time-grid')).dataset.days).toBe('2026-12-16')
    const aside = screen.getByRole('complementary', { hidden: true })
    expect(aside.hasAttribute('inert')).toBe(true)
  })

  it('切換週檢視與前後一週；標題跟著變', async () => {
    const { user } = renderWorkspace()
    await screen.findByTestId('month-view')
    await user.click(screen.getByRole('button', { name: '週' }))
    expect(screen.getByTestId('time-grid').dataset.days).toBe('2026-12-13,2026-12-14,2026-12-15,2026-12-16,2026-12-17,2026-12-18,2026-12-19')
    expect(screen.getByRole('button', { name: '週' }).getAttribute('aria-pressed')).toBe('true')
    await user.click(screen.getByRole('button', { name: '下一週' }))
    expect(rangeTitles()).toEqual(['12/20–26', '2026 年 12 月 20–26 日'])
    expect(search()).toBe('?view=week&date=2026-12-23')
    await user.click(screen.getByRole('button', { name: '今天' }))
    expect(search()).toBe('?view=week')
  })

  it('服務篩選：只把接受該服務的時段交給日曆，面板也知道目前的篩選', async () => {
    const { user } = renderWorkspace()
    expect(await screen.findByText('時段 s-1,s-2')).toBeTruthy()
    await screen.findByRole('option', { name: '命盤論事' })
    await user.selectOptions(screen.getByLabelText('服務'), 'svc-b')
    expect(screen.getByText('時段 s-2')).toBeTruthy()
    expect(screen.getByText('篩選 svc-b')).toBeTruthy()
    expect(search()).toBe('?serviceId=svc-b')
  })

  it('從其他頁來的 ?view=list&serviceId= 直接顯示列表與篩選', async () => {
    renderWorkspace('?view=list&serviceId=svc-a')
    const list = await screen.findByTestId('list-view')
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['s-1'])
    expect(fetchSlots).toHaveBeenCalledWith({ from: '2026-12-01', to: '2026-12-31' }, expect.anything())
  })

  it('點日期：右側換成那天，焦點移到面板標題；點下個月的日期時月曆跟著換月', async () => {
    const { user } = renderWorkspace()
    await screen.findByTestId('month-view')
    await user.click(screen.getByRole('button', { name: '日 2026-12-20' }))
    expect(panelTitle().textContent).toBe('面板 day 2026-12-20')
    await waitFor(() => expect(document.activeElement).toBe(panelTitle()))
    expect(screen.getByTestId('month-view').dataset.selected).toBe('2026-12-20')
    await user.click(screen.getByRole('button', { name: '日 2027-01-02' }))
    expect(screen.getByTestId('month-view').dataset.month).toBe('2027-01')
    expect(params()).toEqual({ panel: 'day', pday: '2027-01-02', date: '2027-01-02' })
  })

  it('格子的「＋」：新增時段接在當天最後一段後面、長度相同', async () => {
    const { user } = renderWorkspace()
    await screen.findByText('時段 s-1,s-2')
    await user.click(screen.getByRole('button', { name: '＋ 2026-12-20' }))
    expect(panelTitle().textContent).toBe('面板 new 2026-12-20 12:00–13:00')
  })

  it('週檢視點空白時間：從那個時間開始新增，不超過下一段的開始', async () => {
    const { user } = renderWorkspace('?view=week&date=2026-12-20')
    await screen.findByTestId('time-grid')
    await waitFor(() => expect(fetchSlots).toHaveBeenCalled())
    await screen.findByText('篩選 全部')
    await user.click(screen.getByRole('button', { name: '空白 2026-12-20 10:30' }))
    expect(panelTitle().textContent).toBe('面板 new 2026-12-20 10:30–11:00')
  })

  it('新增內部行程時點週檢視的空白時間：表單改成那天、那個時間', async () => {
    const { user } = renderWorkspace('?view=week&date=2026-12-20&panel=schedule&pday=2026-12-22')
    await screen.findByText('面板 schedule 2026-12-22')
    await user.click(await screen.findByRole('button', { name: '空白 2026-12-20 10:30' }))
    expect(panelTitle().textContent).toBe('面板 schedule 2026-12-20')
    expect(params()).toMatchObject({ panel: 'schedule', pday: '2026-12-20', start: '10:30' })
  })

  it('舊網址只有時段 id：先取得時段，再打開那天的時段', async () => {
    vi.mocked(fetchSlot).mockResolvedValue({ ...SLOTS[0], date: '2027-01-05' } as AdminSlotDetail)
    renderWorkspace('?panel=slot&slot=s-1')
    await waitFor(() => expect(panelTitle().textContent).toBe('面板 slot 2027-01-05 s-1'))
    expect(fetchSlot).toHaveBeenCalledWith('s-1', expect.anything())
    expect(params()).toEqual({ panel: 'slot', pday: '2027-01-05', slot: 's-1', date: '2027-01-05' })
  })

  it('舊網址的時段已不存在：提示後顯示今天', async () => {
    vi.mocked(fetchSlot).mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: '找不到此時段' }))
    renderWorkspace('?panel=slot&slot=gone')
    expect(await screen.findByText('找不到這個時段')).toBeTruthy()
    await waitFor(() => expect(panelTitle().textContent).toBe('面板 day 2026-12-16'))
  })
})

describe('Workspace 未儲存的修改', () => {
  it('換面板前詢問：繼續編輯留在原處，放棄才換', async () => {
    const { user } = renderWorkspace()
    await screen.findByTestId('month-view')
    await user.click(screen.getByRole('button', { name: '時段 s-1' }))
    expect(panelTitle().textContent).toBe('面板 slot 2026-12-20 s-1')
    await user.click(screen.getByRole('button', { name: '改了' }))
    expect(hasUnsavedChanges()).toBe(true)

    await user.click(screen.getByRole('button', { name: '日 2026-12-18' }))
    const dialog = await screen.findByRole('dialog', { name: '放棄修改？' })
    expect(within(dialog).getByText('剛才的修改還沒儲存。')).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: '繼續編輯' }))
    expect(panelTitle().textContent).toBe('面板 slot 2026-12-20 s-1')

    await user.click(screen.getByRole('button', { name: '日 2026-12-18' }))
    await user.click(within(await screen.findByRole('dialog', { name: '放棄修改？' })).getByRole('button', { name: '放棄' }))
    expect(panelTitle().textContent).toBe('面板 day 2026-12-18')
    await waitFor(() => expect(hasUnsavedChanges()).toBe(false))
  })

  it('同一頁的其他連結（例如側欄）也先詢問', async () => {
    const { user } = renderWorkspace('?panel=slot&pday=2026-12-20&slot=s-1')
    await user.click(await screen.findByRole('button', { name: '改了' }))
    await user.click(screen.getByRole('link', { name: '側欄的時段設定' }))
    const dialog = await screen.findByRole('dialog', { name: '放棄修改？' })
    await user.click(within(dialog).getByRole('button', { name: '繼續編輯' }))
    expect(params()).toEqual({ panel: 'slot', pday: '2026-12-20', slot: 's-1' })

    await user.click(screen.getByRole('link', { name: '側欄的時段設定' }))
    await user.click(within(await screen.findByRole('dialog', { name: '放棄修改？' })).getByRole('button', { name: '放棄' }))
    await waitFor(() => expect(search()).toBe(''))
    expect(panelTitle().textContent).toBe('面板 day 2026-12-16')
  })

  it('儲存後同一個動作裡清除未儲存再切換：不詢問', async () => {
    const { user } = renderWorkspace('?panel=new&pday=2026-12-20')
    await user.click(await screen.findByRole('button', { name: '改了' }))
    await user.click(screen.getByRole('button', { name: '儲存後回到 12/18' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(panelTitle().textContent).toBe('面板 day 2026-12-18')
  })

  it('新增中的表單點日曆只改日期，不詢問也不重開表單', async () => {
    const { user } = renderWorkspace('?panel=new&pday=2026-12-18&start=14:00&end=15:00')
    await user.click(await screen.findByRole('button', { name: '改了' }))
    await user.click(screen.getByRole('button', { name: '日 2026-12-20' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(panelTitle().textContent).toBe('面板 new 2026-12-20 14:00–15:00')
    // 過去的日期不行
    await user.click(screen.getByRole('button', { name: '日 2026-12-10' }))
    expect(await screen.findByText('過去的日期不能新增時段')).toBeTruthy()
  })

  it('有修改時重新整理或關閉分頁，瀏覽器會提醒', async () => {
    const { user } = renderWorkspace('?panel=batch&pday=2026-12-20')
    await user.click(await screen.findByRole('button', { name: '改了' }))
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })

  it('Esc：編輯中回到那天（有修改先詢問）', async () => {
    renderWorkspace('?panel=slot&pday=2026-12-20&slot=s-1')
    await screen.findByText('面板 slot 2026-12-20 s-1')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(panelTitle().textContent).toBe('面板 day 2026-12-20')
  })
})

describe('Workspace 快速新增選單（日曆上點兩下、長按）', () => {
  const quickMenu = (name: string) => screen.findByRole('menu', { name })

  it('月曆：選單出現並聚焦第一項；選「內部行程」打開那天的新增行程（月曆沒有時間）', async () => {
    const { user } = renderWorkspace()
    await screen.findByTestId('month-view')
    await user.click(screen.getByRole('button', { name: '點兩下 2026-12-20' }))
    const menu = await quickMenu('在 12 月 20 日（日） 新增')
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['一個時段', '快速排一天', '內部行程'])
    expect(document.activeElement?.textContent).toBe('一個時段')
    await user.click(within(menu).getByRole('menuitem', { name: '內部行程' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(panelTitle().textContent).toBe('面板 schedule 2026-12-20')
    expect(params()).toEqual({ panel: 'schedule', pday: '2026-12-20' })
  })

  it('週檢視：選「內部行程」帶入點的時間；「一個時段」接在點的時間；「快速排一天」打開那天', async () => {
    const { user } = renderWorkspace('?view=week&date=2026-12-20')
    await screen.findByTestId('time-grid')
    await screen.findByText('篩選 全部')

    await user.click(screen.getByRole('button', { name: '點兩下 2026-12-20 10:30' }))
    await user.click(within(await quickMenu('在 12 月 20 日（日） 10:30 新增')).getByRole('menuitem', { name: '內部行程' }))
    expect(panelTitle().textContent).toBe('面板 schedule 2026-12-20')
    expect(params()).toMatchObject({ panel: 'schedule', pday: '2026-12-20', start: '10:30' })

    await user.click(screen.getByRole('button', { name: '點兩下 2026-12-20 10:30' }))
    await user.click(within(await quickMenu('在 12 月 20 日（日） 10:30 新增')).getByRole('menuitem', { name: '一個時段' }))
    // 與點空白時間相同：從那個時間開始，不超過下一段（11:00）的開始
    expect(panelTitle().textContent).toBe('面板 new 2026-12-20 10:30–11:00')

    await user.click(screen.getByRole('button', { name: '點兩下 2026-12-20 10:30' }))
    await user.click(within(await quickMenu('在 12 月 20 日（日） 10:30 新增')).getByRole('menuitem', { name: '快速排一天' }))
    expect(panelTitle().textContent).toBe('面板 batch 2026-12-20')
  })

  it('有未儲存的修改：選了之後先詢問', async () => {
    const { user } = renderWorkspace('?panel=slot&pday=2026-12-20&slot=s-1')
    await user.click(await screen.findByRole('button', { name: '改了' }))
    await user.click(screen.getByRole('button', { name: '點兩下 2026-12-20' }))
    await user.click(within(await quickMenu('在 12 月 20 日（日） 新增')).getByRole('menuitem', { name: '快速排一天' }))
    const dialog = await screen.findByRole('dialog', { name: '放棄修改？' })
    await user.click(within(dialog).getByRole('button', { name: '繼續編輯' }))
    expect(panelTitle().textContent).toBe('面板 slot 2026-12-20 s-1')

    await user.click(screen.getByRole('button', { name: '點兩下 2026-12-20' }))
    await user.click(within(await quickMenu('在 12 月 20 日（日） 新增')).getByRole('menuitem', { name: '快速排一天' }))
    await user.click(within(await screen.findByRole('dialog', { name: '放棄修改？' })).getByRole('button', { name: '放棄' }))
    expect(panelTitle().textContent).toBe('面板 batch 2026-12-20')
  })

  it('Esc 只關選單、焦點回到日曆，面板不動', async () => {
    const { user } = renderWorkspace('?panel=slot&pday=2026-12-20&slot=s-1')
    await screen.findByText('面板 slot 2026-12-20 s-1')
    await user.click(await screen.findByRole('button', { name: '點兩下 2026-12-20' }))
    await quickMenu('在 12 月 20 日（日） 新增')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(panelTitle().textContent).toBe('面板 slot 2026-12-20 s-1')
    expect(document.activeElement).toBe(screen.getByRole('region', { name: '時段日曆' }))
  })

  it('過去的日期提示不能新增；複製模式不開選單', async () => {
    const { user } = renderWorkspace()
    await screen.findByTestId('month-view')
    await user.click(screen.getByRole('button', { name: '點兩下 2026-12-10' }))
    expect(await screen.findByText('過去的日期不能新增時段')).toBeTruthy()
    expect(screen.queryByRole('menu')).toBeNull()
    cleanup()

    const copying = renderWorkspace('?panel=copy&pday=2026-12-18')
    await copying.user.click(await screen.findByRole('button', { name: '點兩下 2026-12-20' }))
    expect(screen.queryByRole('menu')).toBeNull()
    expect(panelTitle().textContent).toBe('面板 copy 2026-12-18')
  })

  it('換月時關閉選單', async () => {
    const { user } = renderWorkspace()
    await screen.findByTestId('month-view')
    await user.click(screen.getByRole('button', { name: '點兩下 2026-12-20' }))
    await quickMenu('在 12 月 20 日（日） 新增')
    // 不經過按下（pointerdown）直接換月，例如上一頁
    fireEvent.click(screen.getByRole('button', { name: '下個月' }))
    await waitFor(() => expect(screen.getByTestId('month-view').dataset.month).toBe('2027-01'))
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('Workspace 提示與復原', () => {
  it('提示附「復原」：按下後執行復原並顯示「已復原」', async () => {
    undoMock.mockResolvedValue(undefined)
    const { user } = renderWorkspace()
    await user.click(await screen.findByRole('button', { name: '關閉一段' }))
    const status = screen.getByRole('list', { name: '提示訊息' })
    expect(within(status).getByText('已關閉 12/17（四） 09:00–10:00（2 筆預約保留）')).toBeTruthy()
    await user.click(within(status).getByRole('button', { name: '復原' }))
    expect(undoMock).toHaveBeenCalledTimes(1)
    expect(await within(status).findByText('已復原')).toBeTruthy()
    expect(within(status).queryByText(/^已關閉/)).toBeNull()
  })

  it('復原失敗時顯示原因', async () => {
    undoMock.mockRejectedValue(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '版本不符' }))
    const { user } = renderWorkspace()
    await user.click(await screen.findByRole('button', { name: '關閉一段' }))
    await user.click(screen.getByRole('button', { name: '復原' }))
    expect(await screen.findByText(/^無法復原：這筆資料剛被其他人更新/)).toBeTruthy()
  })

  it('修改後背景重新取得時段：日曆上方不多出「正在更新」那一行（日曆不會往下跳）', async () => {
    const { queryClient } = renderWorkspace()
    await screen.findByText('時段 s-1,s-2')
    let release: (slots: AdminSlot[]) => void = () => undefined
    vi.mocked(fetchSlots).mockImplementation(() => new Promise((resolve) => (release = resolve)))
    await act(async () => {
      void queryClient.invalidateQueries({ queryKey: ['booking'] })
    })
    expect(screen.queryByText(/正在更新/)).toBeNull()
    await act(async () => release(SLOTS))
  })

  it('最多同時顯示 2 則', async () => {
    const { user } = renderWorkspace()
    const button = await screen.findByRole('button', { name: '關閉一段' })
    await user.click(button)
    await user.click(button)
    await user.click(button)
    expect(screen.getAllByRole('button', { name: '復原' })).toHaveLength(2)
  })
})

describe('Workspace 複製模式', () => {
  it('點日曆選要貼上的日期，再點一次取消；來源與過去的日期不能選', async () => {
    const { user } = renderWorkspace('?panel=copy&pday=2026-12-18')
    expect(await screen.findByText('在日曆上點選要貼上的日期，再點一次取消。已選 0 天')).toBeTruthy()
    await user.click(await screen.findByRole('button', { name: '日 2026-12-20' }))
    await user.click(screen.getByRole('button', { name: '日 2027-01-02' }))
    expect(screen.getByText('在日曆上點選要貼上的日期，再點一次取消。已選 2 天')).toBeTruthy()
    expect(screen.getByText('貼到 2026-12-20,2027-01-02')).toBeTruthy()
    // 點了下個月的日期也不換面板
    expect(panelTitle().textContent).toBe('面板 copy 2026-12-18')

    await user.click(screen.getByRole('button', { name: '日 2026-12-20' }))
    expect(screen.getByText('貼到 2027-01-02')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '日 2026-12-18' }))
    expect(await screen.findByText('這天是來源')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '日 2026-12-10' }))
    expect(await screen.findByText('不能貼到過去的日期')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '結束複製' }))
    expect(panelTitle().textContent).toBe('面板 day 2026-12-18')
    expect(screen.queryByText(/^在日曆上點選要貼上的日期/)).toBeNull()
  })

  it('列表或日檢視進入複製時改成月曆，才點得到日期', async () => {
    const { user } = renderWorkspace('?view=list')
    await screen.findByTestId('list-view')
    await user.click(screen.getByRole('button', { name: '複製這一天' }))
    expect(await screen.findByTestId('month-view')).toBeTruthy()
    expect(params()).toMatchObject({ view: 'month', panel: 'copy', pday: '2026-12-20' })
  })

  it('複製中改看列表，按「編輯」是結束複製、打開時段，不是把那天加進貼上的日期', async () => {
    const { user } = renderWorkspace('?panel=copy&pday=2026-12-18')
    await screen.findByTestId('month-view')
    await user.click(screen.getByRole('button', { name: '列表' }))
    await user.click(await screen.findByRole('button', { name: '編輯 s-1' }))
    expect(panelTitle().textContent).toBe('面板 slot 2026-12-20 s-1')
    expect(screen.queryByText(/^在日曆上點選要貼上的日期/)).toBeNull()
  })

  it('頁首「新增時段」：在面板的日期新增（沒有時段時 09:00–10:00）', async () => {
    renderWorkspace('?view=list')
    await screen.findByTestId('list-view')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '新增時段' }))
    })
    expect(panelTitle().textContent).toBe('面板 new 2026-12-16 09:00–10:00')
  })
})
