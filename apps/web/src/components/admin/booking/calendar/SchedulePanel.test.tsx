// @vitest-environment happy-dom
import { useState } from 'react'
import { useIsFetching } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import {
  createInternalSchedule,
  deleteInternalSchedule,
  fetchInternalSchedule,
  fetchSlots,
  updateInternalSchedule,
  updateSlot,
} from '../../../../hooks/admin/booking/api'
import type { AdminSlot, AdminSlotDetail, InternalSchedule } from '../../../../hooks/admin/booking/types'
import { ApiError } from '../../../../lib/api/errors'
import { renderWithProviders } from '../../../../test-support/render'
import { SchedulePanel } from './SchedulePanel'
import type { PanelHost, PanelState } from './types'

vi.mock('../../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/admin/booking/api')>()),
  fetchSlots: vi.fn(),
  fetchInternalSchedule: vi.fn(),
  createInternalSchedule: vi.fn(),
  updateInternalSchedule: vi.fn(),
  deleteInternalSchedule: vi.fn(),
  updateSlot: vi.fn(),
}))

type ScheduleState = Extract<PanelState, { mode: 'schedule' }>

const DATE = '2026-12-18'

function schedule(extra: Partial<InternalSchedule> = {}): InternalSchedule {
  return {
    id: 'sch-1',
    title: '道長外出',
    note: null,
    allDay: false,
    date: DATE,
    startTime: '13:00',
    endTime: '17:00',
    startsAt: '2026-12-18T05:00:00.000Z',
    endsAt: '2026-12-18T09:00:00.000Z',
    version: 3,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
}

function slot(id: string, startTime: string, endTime: string, extra: Partial<AdminSlot> = {}): AdminSlot {
  return {
    id,
    date: DATE,
    startTime,
    endTime,
    startsAt: `${DATE}T00:00:00.000Z`,
    endsAt: `${DATE}T01:00:00.000Z`,
    capacity: 2,
    isOpen: true,
    internalNote: null,
    services: [],
    activeCount: 0,
    remaining: 2,
    appointmentCount: 0,
    timeLocked: false,
    deletable: true,
    version: 5,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  } as AdminSlot
}

function createHost() {
  return {
    open: vi.fn<PanelHost['open']>(),
    close: vi.fn<PanelHost['close']>(),
    notify: vi.fn<PanelHost['notify']>(),
    setDirty: vi.fn<PanelHost['setDirty']>(),
    setPreview: vi.fn<PanelHost['setPreview']>(),
  }
}

let host = createHost()

/** 保存面板狀態的外層：按「換到 12/20」模擬使用者點日曆其他日期 */
function Harness({ initial }: { initial: ScheduleState }) {
  const [state, setState] = useState(initial)
  return (
    <>
      <button type="button" onClick={() => setState({ ...state, date: '2026-12-20' })}>
        換到 12/20
      </button>
      <SchedulePanel host={host} state={state} />
    </>
  )
}

/** 工作區依序換面板狀態：按「下一個狀態」模擬使用者在日曆上點兩下別的時間、點其他日期 */
function SequenceHarness({ states }: { states: ScheduleState[] }) {
  const [index, setIndex] = useState(0)
  return (
    <>
      <button type="button" onClick={() => setIndex((i) => Math.min(i + 1, states.length - 1))}>
        下一個狀態
      </button>
      <SchedulePanel host={host} state={states[index] ?? states[0]} />
    </>
  )
}

/** 工作區在資料重新取得時會重新渲染面板（它讀 isFetching）：模擬這個情況 */
function RefetchingHarness({ state }: { state: ScheduleState }) {
  useIsFetching()
  return <SchedulePanel host={host} state={state} />
}

function renderPanel(state: ScheduleState = { mode: 'schedule', date: DATE }) {
  return renderWithProviders(<Harness initial={state} />)
}

/** 最後一次提示訊息的「復原」 */
function lastUndo() {
  const call = host.notify.mock.calls.at(-1)
  const undo = call?.[1]?.undo
  if (!undo) throw new Error('提示訊息沒有復原')
  return undo
}

const titleInput = () => screen.getByLabelText(/^標題/)
const startValue = () => (screen.getByLabelText('開始') as HTMLSelectElement).value
const endValue = () => (screen.getByLabelText('結束') as HTMLSelectElement).value

beforeEach(() => {
  host = createHost()
  vi.mocked(fetchSlots).mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('SchedulePanel 新增', () => {
  it('畫面：返回這天、標題、預設 13:00–17:00；輸入後標示未儲存並回報', async () => {
    const { user } = renderPanel()
    expect(screen.getByRole('button', { name: '‹ 12 月 18 日（五）' })).toBeTruthy()
    expect(screen.getByText('內部行程（只有後台看得到）')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '新增內部行程' })).toBeTruthy()
    expect((screen.getByLabelText('開始') as HTMLSelectElement).value).toBe('13:00')
    expect((screen.getByLabelText('結束') as HTMLSelectElement).value).toBe('17:00')
    expect(screen.queryByText('未儲存')).toBeNull()
    expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'schedule', date: DATE, allDay: false, startTime: '13:00', endTime: '17:00' })

    await user.type(titleInput(), '道長外出')
    expect(screen.getByText('未儲存')).toBeTruthy()
    expect(host.setDirty).toHaveBeenLastCalledWith(true)

    await user.click(screen.getByRole('button', { name: '‹ 12 月 18 日（五）' }))
    expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: DATE })
    await user.click(screen.getByRole('button', { name: '關閉編輯區' }))
    expect(host.close).toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'day', date: DATE })
  })

  it('有時間的行程：送出內容、提示可復原（刪除剛建立的行程）、回到這天', async () => {
    vi.mocked(createInternalSchedule).mockResolvedValue(schedule({ id: 'sch-new', version: 1 }))
    vi.mocked(deleteInternalSchedule).mockResolvedValue(undefined)
    const { user } = renderPanel()

    await user.type(titleInput(), '  道長外出 ')
    await user.selectOptions(screen.getByLabelText('開始'), '14:00')
    // 結束跟著開始移動，保持 4 小時
    expect((screen.getByLabelText('結束') as HTMLSelectElement).value).toBe('18:00')
    await user.click(screen.getByRole('button', { name: '建立' }))

    await waitFor(() => expect(host.notify).toHaveBeenCalled())
    expect(createInternalSchedule).toHaveBeenCalledWith({
      title: '道長外出',
      note: null,
      date: DATE,
      allDay: false,
      startTime: '14:00',
      endTime: '18:00',
    })
    expect(host.notify.mock.calls[0]?.[0]).toBe('已新增內部行程「道長外出」')
    expect(host.setDirty).toHaveBeenLastCalledWith(false)
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'day', date: DATE })

    await lastUndo()()
    expect(deleteInternalSchedule).toHaveBeenCalledWith('sch-new', 1)
  })

  it('整天：隱藏起訖時間，送出不帶時間；備註去掉前後空白', async () => {
    vi.mocked(createInternalSchedule).mockResolvedValue(schedule({ allDay: true, startTime: null, endTime: null }))
    const { user } = renderPanel()

    await user.type(titleInput(), '道長外出')
    await user.click(screen.getByLabelText('整天'))
    expect(screen.queryByLabelText('開始')).toBeNull()
    expect(screen.queryByLabelText('結束')).toBeNull()
    expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'schedule', date: DATE, allDay: true })
    await user.type(screen.getByLabelText(/^備註/), ' 進香團 ')
    await user.click(screen.getByRole('button', { name: '建立' }))

    await waitFor(() => expect(createInternalSchedule).toHaveBeenCalled())
    expect(createInternalSchedule).toHaveBeenCalledWith({ title: '道長外出', note: '進香團', date: DATE, allDay: true })
  })

  it('點日曆其他日期：日期跟著換，其他欄位保留', async () => {
    const { user } = renderPanel()
    await user.type(titleInput(), '道長外出')
    await user.click(screen.getByRole('button', { name: '換到 12/20' }))

    expect((screen.getByLabelText('日期') as HTMLInputElement).value).toBe('2026-12-20')
    expect((titleInput() as HTMLInputElement).value).toBe('道長外出')
    expect(screen.getByRole('button', { name: '‹ 12 月 20 日（日）' })).toBeTruthy()
    expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'schedule', date: '2026-12-20', allDay: false, startTime: '13:00', endTime: '17:00' })
  })

  it('檢查：未填標題、標題超過 60 字、沒有結束時間時不送出', async () => {
    const { user } = renderPanel()
    await user.click(screen.getByRole('button', { name: '建立' }))
    expect(screen.getByText('請填寫標題')).toBeTruthy()
    expect(titleInput().getAttribute('aria-invalid')).toBe('true')

    fireEvent.change(titleInput(), { target: { value: '字'.repeat(61) } })
    expect(screen.queryByText('請填寫標題')).toBeNull()
    expect(screen.getByText('61／60')).toBeTruthy()
    // 開始 22:00 + 4 小時超過一天：結束清空
    await user.selectOptions(screen.getByLabelText('開始'), '22:00')
    expect((screen.getByLabelText('結束') as HTMLSelectElement).value).toBe('')
    await user.click(screen.getByRole('button', { name: '建立' }))

    expect(screen.getByText('標題請在 60 字以內')).toBeTruthy()
    expect(screen.getByText('請選擇結束時間')).toBeTruthy()
    expect(screen.getByLabelText('結束').getAttribute('aria-invalid')).toBe('true')
    expect(createInternalSchedule).not.toHaveBeenCalled()
  })

  it('伺服器欄位錯誤顯示在對應欄位', async () => {
    vi.mocked(createInternalSchedule).mockRejectedValue(
      new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: '資料有誤', fieldErrors: { startTime: '開始時間格式不正確' } }),
    )
    const { user } = renderPanel()
    await user.type(titleInput(), '道長外出')
    await user.click(screen.getByRole('button', { name: '建立' }))

    expect(await screen.findByText('開始時間格式不正確')).toBeTruthy()
    expect(screen.getByLabelText('開始').getAttribute('aria-invalid')).toBe('true')
    expect(host.notify).not.toHaveBeenCalled()
  })

  it('離開面板時清掉預覽與未儲存狀態', async () => {
    const { user, unmount } = renderPanel()
    await user.type(titleInput(), '道')
    unmount()
    expect(host.setPreview).toHaveBeenLastCalledWith(null)
    expect(host.setDirty).toHaveBeenLastCalledWith(false)
  })
})

describe('SchedulePanel 新增時預填時間（在週／日檢視點兩下空白時間）', () => {
  it('只帶開始：結束為一小時後、不是整天、不算未儲存，預覽與送出都用這段時間', async () => {
    vi.mocked(createInternalSchedule).mockResolvedValue(schedule({ startTime: '09:30', endTime: '10:30' }))
    const { user } = renderPanel({ mode: 'schedule', date: DATE, startTime: '09:30' })

    expect(startValue()).toBe('09:30')
    expect(endValue()).toBe('10:30')
    expect((screen.getByLabelText('整天') as HTMLInputElement).checked).toBe(false)
    expect(screen.queryByText('未儲存')).toBeNull()
    expect(host.setDirty).toHaveBeenLastCalledWith(false)
    expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'schedule', date: DATE, allDay: false, startTime: '09:30', endTime: '10:30' })

    await user.type(titleInput(), '開會')
    await user.click(screen.getByRole('button', { name: '建立' }))
    await waitFor(() => expect(createInternalSchedule).toHaveBeenCalled())
    expect(createInternalSchedule).toHaveBeenCalledWith({ title: '開會', note: null, date: DATE, allDay: false, startTime: '09:30', endTime: '10:30' })
  })

  it('帶開始與結束：照樣使用', () => {
    renderPanel({ mode: 'schedule', date: DATE, startTime: '09:30', endTime: '11:45' })
    expect(startValue()).toBe('09:30')
    expect(endValue()).toBe('11:45')
    expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'schedule', date: DATE, allDay: false, startTime: '09:30', endTime: '11:45' })
  })

  it('開始太晚：結束最晚 23:55（時間選單的最後一格）；放不下時開始往前挪，起訖仍有效', () => {
    const cases: Array<[string, string, string]> = [
      // [帶來的開始, 表單的開始, 表單的結束]
      ['22:30', '22:30', '23:30'],
      ['23:00', '23:00', '23:55'],
      ['23:30', '23:30', '23:55'],
      ['23:55', '23:50', '23:55'],
      ['23:59', '23:50', '23:55'],
    ]
    for (const [given, start, end] of cases) {
      renderPanel({ mode: 'schedule', date: DATE, startTime: given })
      expect([given, startValue(), endValue()]).toEqual([given, start, end])
      expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'schedule', date: DATE, allDay: false, startTime: start, endTime: end })
      cleanup()
    }
  })

  it('沒有帶時間、開始格式不對、結束不晚於開始：退回預設 13:00–17:00 或只用開始', () => {
    renderPanel({ mode: 'schedule', date: DATE })
    expect([startValue(), endValue()]).toEqual(['13:00', '17:00'])
    cleanup()
    renderPanel({ mode: 'schedule', date: DATE, startTime: '9:30', endTime: '11:00' })
    expect([startValue(), endValue()]).toEqual(['13:00', '17:00'])
    cleanup()
    renderPanel({ mode: 'schedule', date: DATE, startTime: '09:30', endTime: '09:00' })
    expect([startValue(), endValue()]).toEqual(['09:30', '10:30'])
  })

  it('還沒修改時點兩下別的時間：日期與起訖跟著換，仍不算未儲存', async () => {
    const { user } = renderWithProviders(
      <SequenceHarness
        states={[
          { mode: 'schedule', date: DATE, startTime: '09:00' },
          { mode: 'schedule', date: '2026-12-20', startTime: '14:00', endTime: '16:30' },
        ]}
      />,
    )
    expect([startValue(), endValue()]).toEqual(['09:00', '10:00'])

    await user.click(screen.getByRole('button', { name: '下一個狀態' }))
    expect((screen.getByLabelText('日期') as HTMLInputElement).value).toBe('2026-12-20')
    expect([startValue(), endValue()]).toEqual(['14:00', '16:30'])
    expect(screen.queryByText('未儲存')).toBeNull()
    expect(host.setDirty).toHaveBeenLastCalledWith(false)
    expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'schedule', date: '2026-12-20', allDay: false, startTime: '14:00', endTime: '16:30' })
  })

  it('已輸入標題、勾了整天時點兩下別的時間：起訖跟著換並取消整天、標題保留；之後只點日期時保留起訖', async () => {
    const { user } = renderWithProviders(
      <SequenceHarness
        states={[
          { mode: 'schedule', date: DATE, startTime: '09:00' },
          { mode: 'schedule', date: DATE, startTime: '14:00' },
          { mode: 'schedule', date: '2026-12-21' },
        ]}
      />,
    )
    await user.type(titleInput(), '道長外出')
    await user.click(screen.getByLabelText('整天'))
    expect(screen.queryByLabelText('開始')).toBeNull()

    await user.click(screen.getByRole('button', { name: '下一個狀態' }))
    expect((screen.getByLabelText('整天') as HTMLInputElement).checked).toBe(false)
    expect([startValue(), endValue()]).toEqual(['14:00', '15:00'])
    expect((titleInput() as HTMLInputElement).value).toBe('道長外出')
    expect(screen.getByText('未儲存')).toBeTruthy()
    expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'schedule', date: DATE, allDay: false, startTime: '14:00', endTime: '15:00' })

    await user.click(screen.getByRole('button', { name: '下一個狀態' }))
    expect((screen.getByLabelText('日期') as HTMLInputElement).value).toBe('2026-12-21')
    expect([startValue(), endValue()]).toEqual(['14:00', '15:00'])
    expect((titleInput() as HTMLInputElement).value).toBe('道長外出')
  })

  it('檢查錯誤後點兩下別的時間：起訖的錯誤清掉', async () => {
    const { user } = renderWithProviders(
      <SequenceHarness
        states={[
          { mode: 'schedule', date: DATE, startTime: '09:00' },
          { mode: 'schedule', date: DATE, startTime: '14:00' },
        ]}
      />,
    )
    await user.type(titleInput(), '道長外出')
    // 開始改成 23:30：結束跟著移動一小時會超過一天 → 清空
    await user.selectOptions(screen.getByLabelText('開始'), '23:30')
    expect(endValue()).toBe('')
    await user.click(screen.getByRole('button', { name: '建立' }))
    expect(screen.getByText('請選擇結束時間')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '下一個狀態' }))
    expect([startValue(), endValue()]).toEqual(['14:00', '15:00'])
    expect(screen.queryByText('請選擇結束時間')).toBeNull()
    expect(createInternalSchedule).not.toHaveBeenCalled()
  })
})

describe('SchedulePanel 與已有時段重疊', () => {
  const SLOTS = [
    slot('s-morning', '09:00', '10:00'),
    slot('s-1', '13:00', '14:00', { version: 5 }),
    slot('s-2', '14:00', '15:00', { isOpen: false }),
    slot('s-3', '16:30', '17:30', { version: 8 }),
  ]

  it('列出重疊的時段數，一併關閉開放中的時段，復原時重新開放', async () => {
    vi.mocked(fetchSlots).mockResolvedValue(SLOTS)
    vi.mocked(updateSlot).mockImplementation(async (id, payload) => {
      const source = SLOTS.find((s) => s.id === id)
      return { ...source, isOpen: payload.isOpen ?? true, version: payload.expectedVersion + 1, activeAppointments: [] } as unknown as AdminSlotDetail
    })
    const { user } = renderPanel()

    expect(await screen.findByText('這段時間已有 3 個時段，不會自動關閉。')).toBeTruthy()
    expect(fetchSlots).toHaveBeenCalledWith({ from: DATE, to: DATE }, expect.anything())
    await user.click(screen.getByRole('button', { name: '一併關閉這 2 個時段' }))

    await waitFor(() => expect(host.notify).toHaveBeenCalled())
    expect(updateSlot).toHaveBeenCalledTimes(2)
    expect(updateSlot).toHaveBeenCalledWith('s-1', { expectedVersion: 5, isOpen: false })
    expect(updateSlot).toHaveBeenCalledWith('s-3', { expectedVersion: 8, isOpen: false })
    expect(host.notify.mock.calls[0]?.[0]).toBe('已關閉 2 個時段')

    vi.mocked(updateSlot).mockClear()
    await lastUndo()()
    expect(updateSlot).toHaveBeenCalledWith('s-1', { expectedVersion: 6, isOpen: true })
    expect(updateSlot).toHaveBeenCalledWith('s-3', { expectedVersion: 9, isOpen: true })
  })

  it('整天：這天所有時段都算重疊；沒有開放中的時段時不顯示關閉按鈕', async () => {
    vi.mocked(fetchSlots).mockResolvedValue([slot('a', '09:00', '10:00', { isOpen: false }), slot('b', '20:00', '21:00', { isOpen: false })])
    const { user } = renderPanel()
    await screen.findByLabelText('開始')
    expect(screen.queryByText(/這段時間已有/)).toBeNull()

    await user.click(screen.getByLabelText('整天'))
    expect(await screen.findByText('這段時間已有 2 個時段，不會自動關閉。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /一併關閉/ })).toBeNull()
  })
})

describe('SchedulePanel 修改與刪除', () => {
  const EXISTING: ScheduleState = { mode: 'schedule', date: DATE, scheduleId: 'sch-1' }

  it('載入行程後修改：送出帶版本，提示可復原（改回原本內容）', async () => {
    vi.mocked(fetchInternalSchedule).mockResolvedValue(schedule({ note: '進香' }))
    vi.mocked(updateInternalSchedule).mockImplementation(async (id, payload) => schedule({ ...payload, id, version: 4 } as Partial<InternalSchedule>))
    const { user } = renderPanel(EXISTING)

    expect(await screen.findByRole('heading', { name: '道長外出' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '儲存' })).toBeTruthy()
    expect(host.setPreview).toHaveBeenLastCalledWith({
      kind: 'schedule',
      date: DATE,
      allDay: false,
      startTime: '13:00',
      endTime: '17:00',
      scheduleId: 'sch-1',
    })
    await user.clear(titleInput())
    await user.type(titleInput(), '道長進香')
    await user.click(screen.getByLabelText('整天'))
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await waitFor(() => expect(host.notify).toHaveBeenCalled())
    expect(updateInternalSchedule).toHaveBeenCalledWith('sch-1', {
      expectedVersion: 3,
      title: '道長進香',
      note: '進香',
      date: DATE,
      allDay: true,
    })
    expect(host.notify.mock.calls[0]?.[0]).toBe('已儲存內部行程「道長進香」')
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'day', date: DATE })

    vi.mocked(updateInternalSchedule).mockClear()
    await lastUndo()()
    expect(updateInternalSchedule).toHaveBeenCalledWith('sch-1', {
      expectedVersion: 4,
      title: '道長外出',
      note: '進香',
      date: DATE,
      allDay: false,
      startTime: '13:00',
      endTime: '17:00',
    })
  })

  it('版本衝突：顯示說明並重新取得行程', async () => {
    vi.mocked(fetchInternalSchedule).mockResolvedValue(schedule())
    vi.mocked(updateInternalSchedule).mockRejectedValue(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '已被更新' }))
    const { user } = renderPanel(EXISTING)

    await screen.findByRole('heading', { name: '道長外出' })
    await user.type(titleInput(), '2')
    await user.click(screen.getByRole('button', { name: '儲存' }))

    expect(await screen.findByText('這個行程剛被其他人更新，修改還沒儲存。')).toBeTruthy()
    await waitFor(() => expect(fetchInternalSchedule).toHaveBeenCalledTimes(2))
    expect(host.notify).not.toHaveBeenCalled()
    // 修改仍保留
    expect((titleInput() as HTMLInputElement).value).toBe('道長外出2')
  })

  it('刪除：確認後帶版本刪除，提示可復原（重新建立）', async () => {
    const existing = schedule({ note: '進香' })
    vi.mocked(fetchInternalSchedule).mockResolvedValue(existing)
    vi.mocked(deleteInternalSchedule).mockResolvedValue(undefined)
    vi.mocked(createInternalSchedule).mockResolvedValue(schedule({ id: 'sch-2', version: 1 }))
    const { user } = renderPanel(EXISTING)

    await screen.findByRole('heading', { name: '道長外出' })
    await user.click(screen.getByRole('button', { name: '刪除' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('刪除這個行程？')).toBeTruthy()
    expect(within(dialog).getByText('12/18（五） 道長外出')).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: '刪除' }))

    await waitFor(() => expect(host.notify).toHaveBeenCalled())
    expect(deleteInternalSchedule).toHaveBeenCalledWith('sch-1', 3)
    expect(host.notify.mock.calls[0]?.[0]).toBe('已刪除內部行程「道長外出」')
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'day', date: DATE })

    await lastUndo()()
    expect(createInternalSchedule).toHaveBeenCalledWith({
      title: '道長外出',
      note: '進香',
      date: DATE,
      allDay: false,
      startTime: '13:00',
      endTime: '17:00',
    })
  })

  it('刪除後工作區重新取得資料：不再取得已刪除的行程，仍提示可復原並回到這天', async () => {
    vi.mocked(fetchInternalSchedule)
      .mockResolvedValueOnce(schedule())
      .mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: '找不到此內部行程' }))
    vi.mocked(deleteInternalSchedule).mockResolvedValue(undefined)
    // 重新取得要花一點時間（工作區在這段時間會重新渲染）
    vi.mocked(fetchSlots).mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve([]), 30)))
    const { user } = renderWithProviders(<RefetchingHarness state={EXISTING} />)

    await screen.findByRole('heading', { name: '道長外出' })
    await user.click(screen.getByRole('button', { name: '刪除' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: '刪除' }))

    await waitFor(() => expect(host.notify).toHaveBeenCalled())
    expect(host.notify.mock.calls[0]?.[0]).toBe('已刪除內部行程「道長外出」')
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'day', date: DATE })
    expect(fetchInternalSchedule).toHaveBeenCalledTimes(1)
  })

  it('背景重新取得到較新的版本：儲存仍帶開啟時的版本，不會蓋掉別人的修改', async () => {
    vi.mocked(fetchInternalSchedule).mockResolvedValueOnce(schedule()).mockResolvedValue(schedule({ title: '別人改的', version: 4 }))
    vi.mocked(updateInternalSchedule).mockRejectedValue(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '已被更新' }))
    const { user, queryClient } = renderPanel(EXISTING)

    await screen.findByRole('heading', { name: '道長外出' })
    await user.type(titleInput(), '2')
    await queryClient.invalidateQueries()
    await waitFor(() => expect(fetchInternalSchedule).toHaveBeenCalledTimes(2))
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await waitFor(() => expect(updateInternalSchedule).toHaveBeenCalled())
    expect(vi.mocked(updateInternalSchedule).mock.calls[0]?.[1]).toMatchObject({ expectedVersion: 3, title: '道長外出2' })
    expect(await screen.findByText('這個行程剛被其他人更新，修改還沒儲存。')).toBeTruthy()
  })
})
