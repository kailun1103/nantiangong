// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../../lib/api/errors'
import { addDays } from '../../../../lib/date'
import {
  bulkDeleteSlots,
  copySlot,
  fetchInternalSchedules,
  fetchSlots,
  type InternalScheduleListQuery,
  type SlotCopyPayload,
  type SlotListQuery,
} from '../../../../hooks/admin/booking/api'
import type { AdminSlot, InternalSchedule, SlotCopyItem, SlotCopyResult } from '../../../../hooks/admin/booking/types'
import { renderWithProviders } from '../../../../test-support/render'
import { CopyDayPanel } from './CopyDayPanel'
import type { CalendarPreview, CopyDayPanelProps, NotifyOptions, PanelHost } from './types'

vi.mock('../../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/admin/booking/api')>()),
  copySlot: vi.fn(),
  fetchSlots: vi.fn(),
  fetchInternalSchedules: vi.fn(),
  bulkDeleteSlots: vi.fn(),
}))

const copyMock = vi.mocked(copySlot)
const fetchSlotsMock = vi.mocked(fetchSlots)
const fetchSchedulesMock = vi.mocked(fetchInternalSchedules)
const bulkDeleteMock = vi.mocked(bulkDeleteSlots)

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
  }
}

// 台北今天 2026-12-16（週三）中午。來源 12/22（週二）有三個時段；12/24、12/30 另有時段
const SLOTS: AdminSlot[] = [
  slot('s1', '2026-12-22', '09:00', '10:00'),
  slot('s2', '2026-12-22', '10:00', '11:00', { isOpen: false, internalNote: '道長主持' }),
  slot('s3', '2026-12-22', '14:00', '15:00'),
  slot('x1', '2026-12-24', '09:30', '10:30'),
  slot('x2', '2026-12-30', '10:00', '12:00'),
  slot('old', '2026-12-01', '09:00', '10:00'),
]

function schedule(id: string, date: string, title: string, times: [string, string] | null): InternalSchedule {
  return {
    id,
    title,
    note: null,
    allDay: times === null,
    date,
    startTime: times?.[0] ?? null,
    endTime: times?.[1] ?? null,
    startsAt: `${date}T00:00:00.000Z`,
    endsAt: `${date}T10:00:00.000Z`,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  }
}

// 1/5 整天的內部行程、1/12 下午的內部行程
const SCHEDULES: InternalSchedule[] = [schedule('sch1', '2027-01-05', '法會籌備', null), schedule('sch2', '2027-01-12', '誦經', ['13:30', '14:30'])]

/** 預覽與建立：key 為「日期 開始時間」的項目回報重疊或已過，其餘可建立 */
type Problem = Pick<SlotCopyItem, 'status' | 'message'> & Partial<Pick<SlotCopyItem, 'conflictSlotIds' | 'conflictScheduleIds'>>
let problems: Record<string, Problem> = {}

function copyItem(sourceId: string, date: string, dryRun: boolean): SlotCopyItem {
  const src = SLOTS.find((s) => s.id === sourceId)
  if (!src) throw new Error(`unknown source ${sourceId}`)
  const problem = problems[`${date} ${src.startTime}`]
  const ok = !problem
  return {
    sourceSlotId: sourceId,
    targetDate: date,
    startTime: src.startTime,
    endTime: src.endTime,
    startsAt: `${date}T01:00:00.000Z`,
    endsAt: `${date}T02:00:00.000Z`,
    status: ok ? (dryRun ? 'READY' : 'CREATED') : problem.status,
    message: ok ? null : problem.message,
    conflictSlotIds: problem?.conflictSlotIds ?? [],
    conflictScheduleIds: problem?.conflictScheduleIds ?? [],
    createdSlotId: ok && !dryRun ? `new-${date}-${src.startTime}` : null,
  }
}

function copyResult(payload: SlotCopyPayload): SlotCopyResult {
  const items = payload.targetDates.flatMap((date) => payload.sourceSlotIds.map((id) => copyItem(id, date, payload.dryRun)))
  const ok = items.filter((item) => item.status === 'READY' || item.status === 'CREATED').length
  return { dryRun: payload.dryRun, items, okCount: ok, failedCount: items.length - ok }
}

function makeHost() {
  return {
    open: vi.fn<PanelHost['open']>(),
    close: vi.fn<PanelHost['close']>(),
    notify: vi.fn<PanelHost['notify']>(),
    setDirty: vi.fn<PanelHost['setDirty']>(),
    setPreview: vi.fn<PanelHost['setPreview']>(),
  }
}

let host = makeHost()
const targetChanges: string[][] = []
const resultShown = vi.fn<(shown: boolean) => void>()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T04:00:00.000Z'))
  host = makeHost()
  targetChanges.length = 0
  resultShown.mockReset()
  problems = {}
  fetchSlotsMock.mockImplementation((query: SlotListQuery) =>
    Promise.resolve(SLOTS.filter((s) => s.date >= query.from && s.date <= query.to)),
  )
  fetchSchedulesMock.mockImplementation((query: InternalScheduleListQuery) =>
    Promise.resolve(SCHEDULES.filter((s) => s.date >= query.from && s.date <= query.to)),
  )
  copyMock.mockImplementation((payload: SlotCopyPayload) => Promise.resolve(copyResult(payload)))
  bulkDeleteMock.mockImplementation((ids: string[]) => Promise.resolve({ deletedIds: ids, skipped: [] }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  copyMock.mockReset()
  fetchSlotsMock.mockReset()
  fetchSchedulesMock.mockReset()
  bulkDeleteMock.mockReset()
})

/** 工作區持有目標日期：用 state 保存，模擬點日曆切換 */
function Harness({ state, initialTargets = [] }: { state: CopyDayPanelProps['state']; initialTargets?: string[] }) {
  const [targets, setTargets] = useState(initialTargets)
  return (
    <CopyDayPanel
      host={host}
      state={state}
      targets={targets}
      onTargetsChange={(next) => {
        targetChanges.push(next)
        setTargets(next)
      }}
      onResultShown={resultShown}
    />
  )
}

function renderPanel(options: { date?: string; slotIds?: string[]; targets?: string[] } = {}) {
  const state = { mode: 'copy' as const, date: options.date ?? '2026-12-22', ...(options.slotIds ? { slotIds: options.slotIds } : {}) }
  return renderWithProviders(<Harness state={state} initialTargets={options.targets} />)
}

const lastTargets = () => targetChanges.at(-1)
const previewCalls = () => copyMock.mock.calls.map(([payload]) => payload).filter((payload) => payload.dryRun)
const alertText = () => screen.getByRole('alert').textContent
const summary = () => screen.getByText(/^已選 \d+ 天/).textContent

async function ready() {
  await screen.findByText(/個時段：/)
  await waitFor(() => expect(screen.getByRole('button', { name: '本月還沒排的日子' }).hasAttribute('disabled')).toBe(false))
}

describe('CopyDayPanel 來源', () => {
  it('標題、來源時段與說明；返回這天、關閉', async () => {
    const { user } = renderPanel()
    expect(screen.getByRole('heading', { name: '複製 12/22（二）' })).toBeTruthy()
    expect((await screen.findByText(/個時段：/)).textContent).toContain('3 個時段：09:00、10:00、14:00')
    expect(screen.getByText('服務、名額和說明會一起複製，預約不會。')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '貼到' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '建立' }).hasAttribute('disabled')).toBe(true)
    await user.click(screen.getByRole('button', { name: '‹ 12 月 22 日（二）' }))
    expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: '2026-12-22' })
    await user.click(screen.getByRole('button', { name: '關閉編輯區' }))
    expect(host.close).toHaveBeenCalledTimes(1)
  })

  it('選擇時段：預設全部，取消勾選後預覽只帶勾選的時段', async () => {
    const { user } = renderPanel({ targets: ['2026-12-29'] })
    await ready()
    await user.click(screen.getByRole('button', { name: '選擇時段' }))
    const group = screen.getByRole('group', { name: '要複製的時段' })
    const boxes = within(group).getAllByRole('checkbox')
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([true, true, true])
    expect(group.textContent).toContain('10:00–11:00　名額 2，關閉')
    expect(group.textContent).toContain('道長主持')

    await user.click(within(group).getByRole('checkbox', { name: /10:00–11:00/ }))
    expect(screen.getByText(/個時段：/).textContent).toContain('2 個時段：09:00、14:00')
    await waitFor(() => expect(previewCalls().at(-1)).toEqual({ sourceSlotIds: ['s1', 's3'], targetDates: ['2026-12-29'], dryRun: true }))
    expect(await screen.findByRole('button', { name: '建立 2 個時段' })).toBeTruthy()
  })

  it('從單一時段開始時只帶那個時段，且展開時段清單', async () => {
    renderPanel({ slotIds: ['s3'], targets: ['2026-12-29'] })
    expect((await screen.findByText(/個時段：/)).textContent).toContain('1 個時段：14:00')
    expect(screen.getByRole('button', { name: '收起' }).getAttribute('aria-expanded')).toBe('true')
    await waitFor(() => expect(previewCalls().at(-1)?.sourceSlotIds).toEqual(['s3']))
  })
})

describe('CopyDayPanel 貼到', () => {
  it('下週二、之後 4 週的週二', async () => {
    const { user } = renderPanel()
    await ready()
    await user.click(screen.getByRole('button', { name: '下週二' }))
    expect(lastTargets()).toEqual(['2026-12-29'])
    await user.click(screen.getByRole('button', { name: '之後 4 週的週二' }))
    expect(lastTargets()).toEqual(['2026-12-29', '2027-01-05', '2027-01-12', '2027-01-19'])
  })

  it('來源是過去的日期：從今天之後的第一個同一天開始', async () => {
    const { user } = renderPanel({ date: '2026-12-01' })
    await ready()
    await user.click(screen.getByRole('button', { name: '下週二' }))
    expect(lastTargets()).toEqual(['2026-12-22'])
    await user.click(screen.getByRole('button', { name: '之後 4 週的週二' }))
    expect(lastTargets()).toEqual(['2026-12-22', '2026-12-29', '2027-01-05', '2027-01-12'])
  })

  it('本月還沒排的日子：來源隔天到月底，跳過已有時段的日子', async () => {
    const { user } = renderPanel()
    await ready()
    await user.click(screen.getByRole('button', { name: '本月還沒排的日子' }))
    expect(lastTargets()).toEqual(['2026-12-23', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-31'])
  })

  it('本月還沒排的日子：來源是過去時從明天開始；來源是月底時提示沒有', async () => {
    const { user } = renderPanel({ date: '2026-12-01' })
    await ready()
    await user.click(screen.getByRole('button', { name: '本月還沒排的日子' }))
    expect(lastTargets()?.[0]).toBe('2026-12-17')
    expect(lastTargets()).not.toContain('2026-12-22')
    expect(lastTargets()).not.toContain('2026-12-24')
    expect(lastTargets()).toHaveLength(12)
    cleanup()

    const monthEnd = renderPanel({ date: '2026-12-31' })
    await screen.findByText('這天沒有時段')
    await waitFor(() => expect(screen.getByRole('button', { name: '本月還沒排的日子' }).hasAttribute('disabled')).toBe(false))
    await monthEnd.user.click(screen.getByRole('button', { name: '本月還沒排的日子' }))
    expect(alertText()).toBe('本月沒有還沒排的日子')
  })

  it('已經選了的日期提示，不重複加入', async () => {
    const { user } = renderPanel({ targets: ['2026-12-29'] })
    await ready()
    await user.click(screen.getByRole('button', { name: '下週二' }))
    expect(alertText()).toBe('這些日期已經選了')
    expect(targetChanges).toHaveLength(0)
  })

  it('自訂期間：預設週一以外，不加入過去的日期與來源', async () => {
    const { user } = renderPanel()
    await ready()
    await user.click(screen.getByRole('button', { name: '自訂期間' }))
    expect(screen.getByRole('button', { name: '自訂期間' }).getAttribute('aria-expanded')).toBe('true')
    expect((screen.getByLabelText('起日') as HTMLInputElement).value).toBe('2026-12-23')
    expect((screen.getByLabelText('迄日') as HTMLInputElement).value).toBe('2027-01-05')
    expect((screen.getByRole('checkbox', { name: '星期一' }) as HTMLInputElement).checked).toBe(false)

    fireEvent.change(screen.getByLabelText('起日'), { target: { value: '2026-12-14' } })
    fireEvent.change(screen.getByLabelText('迄日'), { target: { value: '2026-12-28' } })
    await user.click(screen.getByRole('checkbox', { name: '星期六' }))
    await user.click(screen.getByRole('checkbox', { name: '星期日' }))
    await user.click(screen.getByRole('button', { name: '加入' }))
    // 12/14–12/15 已過、12/22 是來源、週一與週末不選
    expect(lastTargets()).toEqual(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-23', '2026-12-24', '2026-12-25'])
  })

  it('自訂期間的檢查：迄日早於起日、沒選星期、超過 62 天', async () => {
    const { user } = renderPanel()
    await ready()
    await user.click(screen.getByRole('button', { name: '自訂期間' }))
    const from = screen.getByLabelText('起日')
    const to = screen.getByLabelText('迄日')

    fireEvent.change(to, { target: { value: '2026-12-20' } })
    await user.click(screen.getByRole('button', { name: '加入' }))
    expect(alertText()).toBe('迄日要在起日之後')

    fireEvent.change(from, { target: { value: '2026-12-17' } })
    fireEvent.change(to, { target: { value: '2027-03-31' } })
    await user.click(screen.getByRole('button', { name: '加入' }))
    expect(alertText()).toBe('一次最多 62 天')
    expect(targetChanges).toHaveLength(0)

    for (const day of ['日', '二', '三', '四', '五', '六']) await user.click(screen.getByRole('checkbox', { name: `星期${day}` }))
    await user.click(screen.getByRole('button', { name: '加入' }))
    expect(alertText()).toBe('請選星期幾')
  })

  it('工作區給的日期超過 62 天時提示且不能建立', async () => {
    renderPanel({ targets: Array.from({ length: 63 }, (_, i) => addDays('2027-01-01', i)) })
    await ready()
    expect(alertText()).toBe('一次最多 62 天')
    expect(screen.getByRole('button', { name: '建立' }).hasAttribute('disabled')).toBe(true)
    expect(previewCalls()).toHaveLength(0)
  })
})

describe('CopyDayPanel 預覽與明細', () => {
  it('摘要、明細、移除與清除；日曆預覽跟著更新', async () => {
    const slotConflict: Problem = { status: 'CONFLICT', message: '與既有時段重疊：2026-12-24 09:30–10:30', conflictSlotIds: ['x1'] }
    const allDay: Problem = { status: 'CONFLICT', message: '與內部行程重疊：法會籌備 整天', conflictScheduleIds: ['sch1'] }
    problems = {
      '2026-12-24 09:00': slotConflict,
      '2026-12-24 10:00': slotConflict,
      '2027-01-05 09:00': allDay,
      '2027-01-05 10:00': allDay,
      '2027-01-05 14:00': allDay,
      '2027-01-12 14:00': { status: 'CONFLICT', message: '與內部行程重疊：誦經 13:30–14:30', conflictScheduleIds: ['sch2'] },
    }
    const { user } = renderPanel({ targets: ['2027-01-12', '2026-12-24', '2027-01-05'] })
    await ready()
    await waitFor(() => expect(summary()).toBe('已選 3 天，共 3 個時段；其中 3 天有時間重疊，重疊的不會建立'))
    expect(previewCalls().at(-1)).toEqual({ sourceSlotIds: ['s1', 's2', 's3'], targetDates: ['2026-12-24', '2027-01-05', '2027-01-12'], dryRun: true })
    expect(screen.getByRole('button', { name: '建立 3 個時段' }).hasAttribute('disabled')).toBe(false)
    expect(host.setDirty).not.toHaveBeenCalledWith(true)

    const preview = host.setPreview.mock.calls.at(-1)?.[0] as Extract<CalendarPreview, { kind: 'copy' }>
    expect(preview.kind).toBe('copy')
    expect(preview.sourceDate).toBe('2026-12-22')
    expect(preview.targets.map((t) => [t.date, t.ok, t.total])).toEqual([
      ['2026-12-24', 1, 3],
      ['2027-01-05', 0, 3],
      ['2027-01-12', 2, 3],
    ])
    expect(preview.targets[0].items[0]).toEqual({ startTime: '09:00', endTime: '10:00', ok: false })

    await user.click(screen.getByRole('button', { name: '明細' }))
    const list = screen.getByRole('list', { name: '已選的日期' })
    // 明細打開後查這些日期的時段與內部行程，寫出跟誰重疊（不重複日期）
    await waitFor(() =>
      expect(within(list).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
        '12/24（四）1 段，2 段重疊×09:00–10:00 跟 09:30–10:30 重疊；10:00–11:00 跟 09:30–10:30 重疊',
        '1/5（二）全部重疊×09:00–10:00 跟內部行程「法會籌備」（整天）重疊；10:00–11:00 跟內部行程「法會籌備」（整天）重疊；14:00–15:00 跟內部行程「法會籌備」（整天）重疊',
        '1/12（二）2 段，1 段重疊×14:00–15:00 跟內部行程「誦經」重疊',
      ]),
    )
    expect(fetchSchedulesMock).toHaveBeenCalledWith({ from: '2026-12-24', to: '2027-01-12' }, expect.anything())

    await user.click(within(list).getByRole('button', { name: '移除 1/5（二）' }))
    expect(lastTargets()).toEqual(['2026-12-24', '2027-01-12'])
    await waitFor(() => expect(summary()).toBe('已選 2 天，共 3 個時段；其中 2 天有時間重疊，重疊的不會建立'))

    await user.click(screen.getByRole('button', { name: '清除' }))
    expect(lastTargets()).toEqual([])
    expect(screen.queryByText(/^已選/)).toBeNull()
    expect(host.setDirty).not.toHaveBeenCalledWith(true)
    expect(host.setPreview).toHaveBeenLastCalledWith({ kind: 'copy', sourceDate: '2026-12-22', targets: [] })
  })

  it('查不到重疊對象時用後端說明（去掉日期）', async () => {
    problems = {
      '2026-12-29 09:00': { status: 'CONFLICT', message: '與既有時段重疊：2026-12-29 09:30–10:30', conflictSlotIds: ['gone'] },
      '2026-12-29 10:00': { status: 'CONFLICT', message: '與本次複製的其他時段重疊' },
    }
    const { user } = renderPanel({ targets: ['2026-12-29'] })
    await ready()
    await user.click(await screen.findByRole('button', { name: '明細' }))
    await waitFor(() => expect(fetchSlotsMock).toHaveBeenCalledWith({ from: '2026-12-29', to: '2026-12-29' }, expect.anything()))
    const row = within(screen.getByRole('list', { name: '已選的日期' })).getByRole('listitem')
    await waitFor(() =>
      expect(row.textContent).toBe('12/29（二）1 段，2 段重疊×09:00–10:00 與既有時段重疊：09:30–10:30；10:00–11:00 與本次複製的其他時段重疊'),
    )
  })

  it('時間已過的時段另外說明', async () => {
    problems = { '2026-12-17 09:00': { status: 'INVALID', message: '時間已過，不能建立' } }
    renderPanel({ targets: ['2026-12-17'] })
    await ready()
    await waitFor(() => expect(summary()).toBe('已選 1 天，共 2 個時段；1 個時段時間已過，不會建立'))
  })

  it('卸載時清掉日曆預覽與未儲存狀態', async () => {
    const { unmount } = renderPanel({ targets: ['2026-12-29'] })
    await ready()
    unmount()
    expect(host.setPreview).toHaveBeenLastCalledWith(null)
    expect(host.setDirty).not.toHaveBeenCalledWith(true)
  })
})

describe('CopyDayPanel 建立', () => {
  it('送出全部目標日期，顯示結果，提示可復原', async () => {
    problems = { '2026-12-29 09:00': { status: 'CONFLICT', message: '與既有時段重疊：09:30–10:30' } }
    const { user } = renderPanel({ targets: ['2026-12-29', '2027-01-05'] })
    await ready()
    await user.click(await screen.findByRole('button', { name: '建立 5 個時段' }))

    await waitFor(() =>
      expect(copyMock).toHaveBeenCalledWith({ sourceSlotIds: ['s1', 's2', 's3'], targetDates: ['2026-12-29', '2027-01-05'], dryRun: false }),
    )
    const title = await screen.findByRole('heading', { name: '已建立 5 個時段' })
    expect(document.activeElement).toBe(title)
    // 結果畫面：工作區收起上方的選日期說明
    expect(resultShown).toHaveBeenLastCalledWith(true)
    expect(screen.getByText('略過 1 個（時間重疊）')).toBeTruthy()
    const rows = within(screen.getByRole('list', { name: '建立結果' })).getAllByRole('listitem')
    expect(rows.map((row) => row.textContent)).toEqual([
      '12/29（二）10:00、14:0009:00–10:00 重疊，略過',
      '1/5（二）09:00、10:00、14:00',
    ])
    expect(lastTargets()).toEqual([])
    expect(host.setDirty).not.toHaveBeenCalledWith(true)

    expect(host.notify).toHaveBeenCalledTimes(1)
    const [message, options] = host.notify.mock.calls[0] as [string, NotifyOptions]
    expect(message).toBe('已建立 5 個時段')
    await options.undo?.()
    expect(bulkDeleteMock).toHaveBeenCalledWith([
      'new-2026-12-29-10:00',
      'new-2026-12-29-14:00',
      'new-2027-01-05-09:00',
      'new-2027-01-05-10:00',
      'new-2027-01-05-14:00',
    ])

    await user.click(screen.getByRole('button', { name: '完成' }))
    expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: '2026-12-22' })
  })

  it('復原時有時段已有預約紀錄：回報沒有刪除的數量', async () => {
    bulkDeleteMock.mockResolvedValue({
      deletedIds: ['new-2026-12-29-09:00'],
      skipped: [{ id: 'new-2026-12-29-10:00', reason: 'IN_USE', message: '此時段有預約紀錄，不能刪除；可以改為關閉' }],
    })
    const { user } = renderPanel({ slotIds: ['s1', 's2'], targets: ['2026-12-29'] })
    await user.click(await screen.findByRole('button', { name: '建立 2 個時段' }))
    await screen.findByRole('heading', { name: '已建立 2 個時段' })
    const [, options] = host.notify.mock.calls[0] as [string, NotifyOptions]
    await expect(options.undo?.()).rejects.toThrow('已刪除 1 個時段；1 個時段已有預約紀錄，沒有刪除')
  })

  it('再複製到其他日期：回到選日期的畫面', async () => {
    const { user } = renderPanel({ targets: ['2026-12-29'] })
    await user.click(await screen.findByRole('button', { name: '建立 3 個時段' }))
    await user.click(await screen.findByRole('button', { name: '再複製到其他日期' }))
    expect(screen.getByRole('heading', { name: '複製 12/22（二）' })).toBeTruthy()
    expect(screen.queryByText(/^已選/)).toBeNull()
    expect(screen.getByRole('button', { name: '建立' }).hasAttribute('disabled')).toBe(true)
  })

  it('結果畫面時在日曆上點日期：回到選日期的畫面（跟原型相同）', async () => {
    /** 工作區在複製模式下點日曆時直接改目標日期（不經過面板） */
    function CalendarHarness() {
      const [targets, setTargets] = useState(['2026-12-29'])
      return (
        <>
          <button type="button" onClick={() => setTargets((current) => [...current, '2027-01-12'])}>
            點日曆 1/12
          </button>
          <CopyDayPanel host={host} state={{ mode: 'copy', date: '2026-12-22' }} targets={targets} onTargetsChange={setTargets} />
        </>
      )
    }
    const { user } = renderWithProviders(<CalendarHarness />)
    await user.click(await screen.findByRole('button', { name: '建立 3 個時段' }))
    await screen.findByRole('heading', { name: '已建立 3 個時段' })

    await user.click(screen.getByRole('button', { name: '點日曆 1/12' }))
    expect(screen.getByRole('heading', { name: '複製 12/22（二）' })).toBeTruthy()
    expect(summary()).toMatch(/^已選 1 天/)
    expect(host.setDirty).not.toHaveBeenCalledWith(true)
  })

  it('建立失敗時顯示原因，日期保留', async () => {
    copyMock.mockImplementation((payload: SlotCopyPayload) =>
      payload.dryRun ? Promise.resolve(copyResult(payload)) : Promise.reject(new ApiError({ status: 503, code: 'HTTP_503', message: '系統暫時無法處理，請稍後再試。' })),
    )
    const { user } = renderPanel({ targets: ['2026-12-29'] })
    await user.click(await screen.findByRole('button', { name: '建立 3 個時段' }))
    expect((await screen.findByRole('alert')).textContent).toBe('系統暫時無法處理，請稍後再試。')
    expect(summary()).toBe('已選 1 天，共 3 個時段')
    expect(host.notify).not.toHaveBeenCalled()
  })
})

describe('CopyDayPanel 數量上限與播報', () => {
  it('來源超過 50 個時段：提示用「選擇時段」挑選，不送預覽、不能建立', async () => {
    const many = Array.from({ length: 51 }, (_, i) => {
      const start = 6 * 60 + i * 20
      const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
      return slot(`m${i}`, '2027-02-02', hhmm(start), hhmm(start + 15))
    })
    fetchSlotsMock.mockImplementation((query: SlotListQuery) => Promise.resolve(many.filter((s) => s.date >= query.from && s.date <= query.to)))
    renderPanel({ date: '2027-02-02', targets: ['2027-02-09'] })
    expect(await screen.findByText('一次最多複製 50 個時段，請按「選擇時段」挑選')).toBeTruthy()
    expect(previewCalls()).toEqual([])
    expect(screen.getByRole('button', { name: '建立' }).hasAttribute('disabled')).toBe(true)
  })

  it('摘要的播報區在選日期前就存在（第一次選日期才讀得到）', async () => {
    const { user } = renderPanel()
    await ready()
    const region = screen.getByRole('status')
    expect(region.textContent).toBe('')
    await user.click(screen.getByRole('button', { name: '下週二' }))
    await waitFor(() => expect(region.textContent).toMatch(/^已選 1 天/))
    expect(resultShown).not.toHaveBeenCalledWith(true)
  })
})
