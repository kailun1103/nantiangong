// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../../lib/api/errors'
import { fetchBookingServices, fetchInternalSchedules, fetchSlot, fetchSlots, updateSlot } from '../../../../hooks/admin/booking/api'
import type { AdminSlot, AdminSlotDetail, InternalSchedule } from '../../../../hooks/admin/booking/types'
import { deferred } from '../../../../test-support/fixtures'
import { renderWithProviders } from '../../../../test-support/render'
import { STALE_MESSAGE } from '../bookingErrors'
import { DayPanel } from './DayPanel'
import type { NotifyOptions, PanelHost } from './types'

vi.mock('../../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/admin/booking/api')>()),
  fetchSlots: vi.fn(),
  fetchSlot: vi.fn(),
  updateSlot: vi.fn(),
  fetchInternalSchedules: vi.fn(),
  fetchBookingServices: vi.fn(),
}))

const slotsMock = vi.mocked(fetchSlots)
const slotMock = vi.mocked(fetchSlot)
const updateMock = vi.mocked(updateSlot)
const schedulesMock = vi.mocked(fetchInternalSchedules)
const servicesMock = vi.mocked(fetchBookingServices)

// 面板日期 12/17（週四），今天 12/16
const DATE = '2026-12-17'
const TODAY = '2026-12-16'
const SVC_A = { id: 'svc-a', code: 'BUYUN', name: '補運祭改' }
const SVC_B = { id: 'svc-b', code: 'LIGHT', name: '光明燈' }

function slot(id: string, startTime: string, endTime: string, extra: Partial<AdminSlot> = {}): AdminSlot {
  const capacity = extra.capacity ?? 3
  const activeCount = extra.activeCount ?? 0
  return {
    id,
    date: DATE,
    startTime,
    endTime,
    startsAt: `${DATE}T01:00:00.000Z`,
    endsAt: `${DATE}T02:00:00.000Z`,
    capacity,
    isOpen: true,
    internalNote: null,
    services: [SVC_A],
    activeCount,
    remaining: Math.max(0, capacity - activeCount),
    appointmentCount: activeCount,
    timeLocked: activeCount > 0,
    deletable: activeCount === 0,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
}

function detail(base: AdminSlot, extra: Partial<AdminSlotDetail> = {}): AdminSlotDetail {
  return { ...base, activeAppointments: [], updatedBy: null, ...extra }
}

// 09:00 剩 1 位（2 筆預約）、10:00 已滿、14:00 關閉
const S1 = slot('s1', '09:00', '10:00', { capacity: 3, activeCount: 2, version: 3, internalNote: '道長主持' })
const S2 = slot('s2', '10:00', '11:00', { capacity: 2, activeCount: 2, services: [SVC_A, SVC_B] })
const S3 = slot('s3', '14:00', '15:00', { capacity: 3, activeCount: 1, isOpen: false, version: 5, services: [SVC_B] })

function schedule(id: string, title: string, extra: Partial<InternalSchedule> = {}): InternalSchedule {
  return {
    id,
    title,
    note: null,
    allDay: true,
    date: DATE,
    startTime: null,
    endTime: null,
    startsAt: `${DATE}T00:00:00.000Z`,
    endsAt: `${DATE}T16:00:00.000Z`,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
}

/** PATCH 成功：套用修改、版本加一 */
function patchOk() {
  updateMock.mockImplementation(async (id, payload) => {
    const base = [S1, S2, S3].find((s) => s.id === id) ?? S1
    const capacity = payload.capacity ?? base.capacity
    return detail({
      ...base,
      isOpen: payload.isOpen ?? base.isOpen,
      capacity,
      remaining: Math.max(0, capacity - base.activeCount),
      version: payload.expectedVersion + 1,
    })
  })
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

type Host = ReturnType<typeof createHost>

function renderPanel({ date = DATE, today = TODAY, serviceId = null as string | null, host = createHost() } = {}) {
  const result = renderWithProviders(<DayPanel host={host} state={{ mode: 'day', date }} today={today} serviceId={serviceId} />)
  return { ...result, host }
}

/** 最後一次提示的「復原」 */
function lastUndo(host: Host): () => Promise<void> | void {
  const options = host.notify.mock.calls.at(-1)?.[1] as NotifyOptions | undefined
  if (!options?.undo) throw new Error('最後一次提示沒有復原')
  return options.undo
}

beforeEach(() => {
  slotsMock.mockResolvedValue([S1, S2, S3])
  schedulesMock.mockResolvedValue([])
  servicesMock.mockResolvedValue([])
  slotMock.mockResolvedValue(detail(S1))
  patchOk()
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('DayPanel 內容', () => {
  it('標題、摘要、每段時段與開關', async () => {
    renderPanel()
    expect(await screen.findByText('3 個時段，剩 1 位')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('12 月 17 日（四）')
    expect(slotsMock).toHaveBeenCalledWith({ from: DATE, to: DATE }, expect.anything())

    const row1 = screen.getByRole('button', { name: '09:00–10:00 剩 1 位' })
    expect(row1.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByRole('button', { name: '10:00–11:00 已滿' })).toBeTruthy()
    const closedRow = screen.getByRole('button', { name: '14:00–15:00 關閉' })
    expect(within(closedRow).getByText('14:00–15:00').className).toContain('line-through')
    expect(within(screen.getByRole('button', { name: '10:00–11:00 已滿' })).getByText('已滿').className).toContain('text-vermilion-deep')

    expect((screen.getByRole('switch', { name: '09:00–10:00 開放預約' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('switch', { name: '14:00–15:00 開放預約' }) as HTMLInputElement).checked).toBe(false)
    // 收合時備註顯示一行
    expect(screen.getByText('道長主持')).toBeTruthy()
  })

  it('今天的日期標示「今天」；手機的 × 關閉面板', async () => {
    const { host, user } = renderPanel({ today: DATE })
    expect((await screen.findByRole('heading', { level: 2 })).textContent).toBe('12 月 17 日（四）今天')
    await user.click(screen.getByRole('button', { name: '關閉編輯區' }))
    expect(host.close).toHaveBeenCalledTimes(1)
  })

  it('摘要：全部關閉、已滿、沒有時段', async () => {
    slotsMock.mockResolvedValue([{ ...S1, isOpen: false }, S3])
    renderPanel()
    expect(await screen.findByText('2 個時段，全部關閉')).toBeTruthy()
    cleanup()

    slotsMock.mockResolvedValue([S2])
    renderPanel()
    expect(await screen.findByText('1 個時段，已滿')).toBeTruthy()
    cleanup()

    slotsMock.mockResolvedValue([])
    renderPanel()
    expect(await screen.findByText('沒有時段')).toBeTruthy()
    expect(screen.queryByText('時段', { exact: true })).toBeNull()
  })

  it('服務篩選：只列出接受該服務的時段', async () => {
    renderPanel({ serviceId: 'svc-b' })
    expect(await screen.findByText('2 個時段，已滿')).toBeTruthy()
    expect(screen.getByText('只顯示「光明燈」')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^09:00–10:00/ })).toBeNull()
    expect(screen.getByRole('button', { name: '10:00–11:00 已滿' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '14:00–15:00 關閉' })).toBeTruthy()
  })

  it('內部行程列在時段上方，點了開啟行程', async () => {
    schedulesMock.mockResolvedValue([
      schedule('n2', '師父外出', { allDay: false, startTime: '13:00', endTime: '14:00' }),
      schedule('n1', '法會籌備'),
      schedule('other', '別天的行程', { date: '2026-12-18' }),
    ])
    const { host, user } = renderPanel()
    const items = await screen.findAllByRole('button', { name: /^內部行程：/ })
    expect(items.map((b) => b.getAttribute('aria-label'))).toEqual(['內部行程：法會籌備 整天', '內部行程：師父外出 13:00–14:00'])
    expect(items[0].textContent).toBe('法會籌備整天')
    await user.click(items[1])
    expect(host.open).toHaveBeenCalledWith({ mode: 'schedule', date: DATE, scheduleId: 'n2' })
  })
})

describe('DayPanel 開關', () => {
  it('關閉一段：PATCH 帶版本，提示附復原；復原用新的版本改回', async () => {
    const { host, user } = renderPanel()
    await user.click(await screen.findByRole('switch', { name: '09:00–10:00 開放預約' }))

    await waitFor(() => expect(host.notify).toHaveBeenCalledTimes(1))
    expect(updateMock).toHaveBeenCalledWith('s1', { expectedVersion: 3, isOpen: false })
    expect(host.notify.mock.calls[0][0]).toBe('已關閉 12/17（四） 09:00–10:00（2 筆預約保留）')
    expect(screen.getByRole('button', { name: '09:00–10:00 關閉' })).toBeTruthy()

    await lastUndo(host)()
    expect(updateMock).toHaveBeenLastCalledWith('s1', { expectedVersion: 4, isOpen: true })
  })

  it('開放沒有預約保留字樣', async () => {
    slotsMock.mockResolvedValue([{ ...S3, activeCount: 0, remaining: 3 }])
    const { host, user } = renderPanel()
    await user.click(await screen.findByRole('switch', { name: '14:00–15:00 開放預約' }))
    await waitFor(() => expect(host.notify).toHaveBeenCalledWith('已開放 12/17（四） 14:00–15:00', expect.objectContaining({ undo: expect.any(Function) })))
    expect(updateMock).toHaveBeenCalledWith('s3', { expectedVersion: 5, isOpen: true })
  })

  it('送出中不接受下一次切換；之後用回傳的版本（不是列表的舊版本）', async () => {
    const pending = deferred<AdminSlotDetail>()
    updateMock.mockReturnValueOnce(pending.promise)
    const { host, user } = renderPanel()
    const toggle = await screen.findByRole('switch', { name: '09:00–10:00 開放預約' })

    await user.click(toggle)
    expect((toggle as HTMLInputElement).checked).toBe(false)
    expect(toggle.getAttribute('aria-disabled')).toBe('true')
    await user.click(toggle)
    await user.click(toggle)
    expect(updateMock).toHaveBeenCalledTimes(1)

    pending.resolve(detail({ ...S1, isOpen: false, version: 4 }))
    await waitFor(() => expect(host.notify).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(toggle.getAttribute('aria-disabled')).toBeNull())
    expect((toggle as HTMLInputElement).checked).toBe(false)

    // 列表仍回傳 version 3，下一次切換要用 PATCH 回傳的 version 4
    await user.click(toggle)
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2))
    expect(updateMock).toHaveBeenLastCalledWith('s1', { expectedVersion: 4, isOpen: true })
  })

  it('版本衝突：提示原因、重新取得、開關回到原狀', async () => {
    updateMock.mockRejectedValueOnce(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '版本衝突' }))
    const { host, user } = renderPanel()
    const toggle = await screen.findByRole('switch', { name: '09:00–10:00 開放預約' })
    const fetchesBefore = slotsMock.mock.calls.length

    await user.click(toggle)
    await waitFor(() => expect(host.notify).toHaveBeenCalledWith(STALE_MESSAGE))
    expect(host.notify.mock.calls[0][1]).toBeUndefined()
    await waitFor(() => expect(slotsMock.mock.calls.length).toBeGreaterThan(fetchesBefore))
    expect((toggle as HTMLInputElement).checked).toBe(true)
  })

  it('復原失敗時 reject（由提示列顯示原因）', async () => {
    const { host, user } = renderPanel()
    await user.click(await screen.findByRole('switch', { name: '09:00–10:00 開放預約' }))
    await waitFor(() => expect(host.notify).toHaveBeenCalledTimes(1))

    const conflict = new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '版本衝突' })
    updateMock.mockRejectedValueOnce(conflict)
    await expect(Promise.resolve(lastUndo(host)())).rejects.toBe(conflict)
    expect(host.notify).toHaveBeenCalledTimes(1)
  })
})

describe('DayPanel 展開與名額', () => {
  it('展開：名額、已預約、服務、備註、預約人與編輯', async () => {
    slotMock.mockResolvedValue(
      detail(S1, {
        activeAppointments: [
          { id: 'a1', reference: 'R1', participantName: '王小明', status: 'CONFIRMED', serviceId: 'svc-a', serviceName: '補運祭改', startTime: '09:00', endTime: '10:00', slotCount: 1 },
          { id: 'a2', reference: 'R2', participantName: '李大華', status: 'PENDING', serviceId: 'svc-a', serviceName: '補運祭改', startTime: '09:00', endTime: '10:00', slotCount: 1 },
        ],
      }),
    )
    const { host, user } = renderPanel()
    const row = await screen.findByRole('button', { name: '09:00–10:00 剩 1 位' })
    expect(slotMock).not.toHaveBeenCalled()

    await user.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect((screen.getByLabelText('名額') as HTMLInputElement).value).toBe('3')
    expect(screen.getByText('已預約 2')).toBeTruthy()
    expect(screen.getByText('補運祭改')).toBeTruthy()
    expect(screen.getAllByText('道長主持')).toHaveLength(1)
    expect(await screen.findByText('預約：王小明、李大華')).toBeTruthy()
    expect(slotMock).toHaveBeenCalledWith('s1', expect.anything())

    await user.click(screen.getByRole('button', { name: '編輯' }))
    expect(host.open).toHaveBeenCalledWith({ mode: 'slot', date: DATE, slotId: 's1' })

    // 再點一次收合
    await user.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByLabelText('名額')).toBeNull()
  })

  it('名額不能低於已預約人數', async () => {
    const { user } = renderPanel()
    await user.click(await screen.findByRole('button', { name: '10:00–11:00 已滿' }))
    expect(screen.getByRole('button', { name: '10:00–11:00 名額減一' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: '10:00–11:00 名額加一' }).hasAttribute('disabled')).toBe(false)
    expect(screen.queryByText(/^預約：/)).toBeNull()
  })

  it('連按 ＋ 只送出一次，提示附復原；復原用新的版本改回', async () => {
    const { host, user } = renderPanel()
    await user.click(await screen.findByRole('button', { name: '09:00–10:00 剩 1 位' }))
    const plus = screen.getByRole('button', { name: '09:00–10:00 名額加一' })
    await user.click(plus)
    await user.click(plus)
    expect((screen.getByLabelText('名額') as HTMLInputElement).value).toBe('5')

    await waitFor(() => expect(host.notify).toHaveBeenCalledTimes(1), { timeout: 2000 })
    expect(updateMock).toHaveBeenCalledTimes(1)
    expect(updateMock).toHaveBeenCalledWith('s1', { expectedVersion: 3, capacity: 5 })
    expect(host.notify.mock.calls[0][0]).toBe('12/17（四） 09:00–10:00 名額改為 5')
    expect(screen.getByRole('button', { name: '09:00–10:00 剩 3 位' })).toBeTruthy()

    await lastUndo(host)()
    expect(updateMock).toHaveBeenLastCalledWith('s1', { expectedVersion: 4, capacity: 3 })
  })

  it('輸入低於已預約人數時以已預約人數為準', async () => {
    const { host, user } = renderPanel()
    await user.click(await screen.findByRole('button', { name: '09:00–10:00 剩 1 位' }))
    const input = screen.getByLabelText('名額') as HTMLInputElement
    fireEvent.change(input, { target: { value: '1' } })
    fireEvent.blur(input)
    // 已預約 2、原本 3：改為 2
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith('s1', { expectedVersion: 3, capacity: 2 }))
    await waitFor(() => expect(host.notify).toHaveBeenCalledWith('12/17（四） 09:00–10:00 名額改為 2', expect.anything()))
  })
})

describe('DayPanel 下方操作', () => {
  it('有時段的日期：新增 ▾、複製這一天、⋯', async () => {
    const { host, user } = renderPanel()
    const add = await screen.findByRole('button', { name: '新增' })
    expect(add.className).toContain('btn-primary')
    expect(add.getAttribute('aria-haspopup')).toBe('menu')
    expect(add.getAttribute('aria-expanded')).toBe('false')

    await user.click(add)
    const menu = screen.getByRole('menu', { name: '新增' })
    expect(add.getAttribute('aria-expanded')).toBe('true')
    expect(within(menu).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['一個時段', '快速排一天', '內部行程'])
    await waitFor(() => expect(document.activeElement?.textContent).toBe('一個時段'))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement?.textContent).toBe('快速排一天')

    // Escape 只關選單，焦點回到按鈕
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(add)

    await user.click(add)
    await user.click(screen.getByRole('menuitem', { name: '一個時段' }))
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'new', date: DATE })
    expect(screen.queryByRole('menu')).toBeNull()

    await user.click(add)
    await user.click(screen.getByRole('menuitem', { name: '快速排一天' }))
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'batch', date: DATE })

    await user.click(add)
    await user.click(screen.getByRole('menuitem', { name: '內部行程' }))
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'schedule', date: DATE })

    await user.click(screen.getByRole('button', { name: '複製這一天' }))
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'copy', date: DATE })
  })

  it('點選單以外的地方關閉選單', async () => {
    const { user } = renderPanel()
    await user.click(await screen.findByRole('button', { name: '更多操作' }))
    expect(screen.getByRole('menu', { name: '更多操作' })).toBeTruthy()
    await user.click(screen.getByText('3 個時段，剩 1 位'))
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('⋯ 關閉這天全部時段：逐段 PATCH，一個提示、一次復原', async () => {
    const { host, user } = renderPanel()
    await user.click(await screen.findByRole('button', { name: '更多操作' }))
    await user.click(screen.getByRole('menuitem', { name: '關閉這天全部時段' }))

    await waitFor(() => expect(host.notify).toHaveBeenCalledTimes(1))
    expect(updateMock).toHaveBeenCalledTimes(2)
    expect(updateMock).toHaveBeenCalledWith('s1', { expectedVersion: 3, isOpen: false })
    expect(updateMock).toHaveBeenCalledWith('s2', { expectedVersion: 1, isOpen: false })
    expect(host.notify.mock.calls[0][0]).toBe('已關閉 12/17（四） 全部時段（4 筆預約保留）')
    expect(screen.getByText('3 個時段，全部關閉')).toBeTruthy()

    await lastUndo(host)()
    expect(updateMock).toHaveBeenCalledWith('s1', { expectedVersion: 4, isOpen: true })
    expect(updateMock).toHaveBeenCalledWith('s2', { expectedVersion: 2, isOpen: true })
    expect(updateMock).toHaveBeenCalledTimes(4)
  })

  it('全部關閉的日期：⋯ 改為開放這天全部時段', async () => {
    slotsMock.mockResolvedValue([{ ...S1, isOpen: false }, S3])
    const { host, user } = renderPanel()
    await user.click(await screen.findByRole('button', { name: '更多操作' }))
    await user.click(screen.getByRole('menuitem', { name: '開放這天全部時段' }))
    await waitFor(() => expect(host.notify).toHaveBeenCalledWith('已開放 12/17（四） 全部時段', expect.anything()))
    expect(updateMock).toHaveBeenCalledTimes(2)
  })

  it('沒有時段的日期：快速排一天為主要按鈕，另有新增 ▾', async () => {
    slotsMock.mockResolvedValue([])
    const { host, user } = renderPanel()
    const batch = await screen.findByRole('button', { name: '快速排一天' })
    expect(batch.className).toContain('btn-primary')
    expect(screen.getByRole('button', { name: '新增' }).className).not.toContain('btn-primary')
    expect(screen.queryByRole('button', { name: '複製這一天' })).toBeNull()
    expect(screen.queryByRole('button', { name: '更多操作' })).toBeNull()
    await user.click(batch)
    expect(host.open).toHaveBeenCalledWith({ mode: 'batch', date: DATE })
  })

  it('過去的日期：只能複製；內部行程仍可點', async () => {
    schedulesMock.mockResolvedValue([schedule('n1', '法會籌備', { date: '2026-12-10' })])
    slotsMock.mockResolvedValue([{ ...S1, date: '2026-12-10' }])
    const { host, user } = renderPanel({ date: '2026-12-10' })
    await screen.findByRole('button', { name: '09:00–10:00 剩 1 位' })
    expect(screen.queryByRole('button', { name: '新增' })).toBeNull()
    expect(screen.queryByRole('button', { name: '快速排一天' })).toBeNull()
    expect(screen.queryByRole('button', { name: '更多操作' })).toBeNull()
    await user.click(screen.getByRole('button', { name: '複製這一天' }))
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'copy', date: '2026-12-10' })
    await user.click(await screen.findByRole('button', { name: '內部行程：法會籌備 整天' }))
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'schedule', date: '2026-12-10', scheduleId: 'n1' })
  })

  it('過去沒有時段的日期：沒有任何操作按鈕', async () => {
    slotsMock.mockResolvedValue([])
    renderPanel({ date: '2026-12-10' })
    expect(await screen.findByText('沒有時段')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '複製這一天' })).toBeNull()
    expect(screen.queryByRole('button', { name: '快速排一天' })).toBeNull()
  })
})
