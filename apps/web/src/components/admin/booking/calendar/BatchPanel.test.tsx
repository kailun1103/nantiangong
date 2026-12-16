// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { ApiError } from '../../../../lib/api/errors'
import { batchCreateSlots, bulkDeleteSlots, fetchBookingServices, fetchSlots } from '../../../../hooks/admin/booking/api'
import type {
  AdminBookingService,
  AdminSlot,
  BatchCreateSlotsInput,
  SlotBatchItem,
  SlotCopyItemStatus,
} from '../../../../hooks/admin/booking/types'
import { renderWithProviders } from '../../../../test-support/render'
import { BatchPanel } from './BatchPanel'
import { batchPlan, fromMin } from './time'
import type { CalendarPreview, PanelHost } from './types'

vi.mock('../../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/admin/booking/api')>()),
  fetchBookingServices: vi.fn(),
  fetchSlots: vi.fn(),
  batchCreateSlots: vi.fn(),
  bulkDeleteSlots: vi.fn(),
}))

// batchPlan 照常計算；「超過 96 段」的測試改成回傳更多段（每段長度選項最短 15 分鐘，畫面上排不到 97 段）
vi.mock('./time', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./time')>()
  return { ...actual, batchPlan: vi.fn(actual.batchPlan) }
})
const actualTime = await vi.importActual<typeof import('./time')>('./time')
const planMock = vi.mocked(batchPlan)

const servicesMock = vi.mocked(fetchBookingServices)
const slotsMock = vi.mocked(fetchSlots)
const batchMock = vi.mocked(batchCreateSlots)
const bulkDeleteMock = vi.mocked(bulkDeleteSlots)

// 台北今天固定為 2026-12-16（週三）；只替換 Date，計時器照常運作
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T02:00:00.000Z'))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  servicesMock.mockReset()
  slotsMock.mockReset()
  batchMock.mockReset()
  bulkDeleteMock.mockReset()
  planMock.mockImplementation(actualTime.batchPlan)
})

const DATE = '2026-12-29' // 週二

function service(id: string, name: string, extra: Partial<AdminBookingService> = {}): AdminBookingService {
  return {
    id,
    code: id,
    contentEntryId: `content-${id}`,
    name,
    slug: id,
    publicStatus: 'PUBLISHED',
    bookingEnabled: true,
    specialDateOnly: false,
    allowMultiSlot: false,
    bookable: true,
    futureSlotCount: 0,
    futureOpenSlotCount: 0,
    futureActiveAppointmentCount: 0,
    version: 1,
    updatedAt: '2026-12-01T00:00:00.000Z',
    updatedBy: null,
    ...extra,
  }
}

const SERVICES = [
  service('svc-a', '補運祭改'),
  service('svc-b', '收驚'),
  service('svc-c', '天赦日補運', { specialDateOnly: true }),
]

function slot(id: string, date: string, startTime: string, endTime: string, extra: Partial<AdminSlot> = {}): AdminSlot {
  return {
    id,
    date,
    startTime,
    endTime,
    startsAt: new Date(`${date}T${startTime}:00+08:00`).toISOString(),
    endsAt: new Date(`${date}T${endTime}:00+08:00`).toISOString(),
    capacity: 1,
    isOpen: true,
    internalNote: null,
    services: [{ id: 'svc-a', code: 'svc-a', name: '補運祭改' }],
    activeCount: 0,
    remaining: 1,
    appointmentCount: 0,
    timeLocked: false,
    deletable: true,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
}

/** 後端批次建立：statuses 指定某段（以開始時間）的狀態，其餘可以建立 */
function respondBatch(statuses: Record<string, { status: SlotCopyItemStatus; message?: string }> = {}) {
  batchMock.mockImplementation(async (input: BatchCreateSlotsInput) => {
    const items: SlotBatchItem[] = input.items.map((it) => {
      const given = statuses[it.startTime]
      const ok = !given
      return {
        startTime: it.startTime,
        endTime: it.endTime,
        startsAt: new Date(`${input.date}T${it.startTime}:00+08:00`).toISOString(),
        endsAt: new Date(`${input.date}T${it.endTime}:00+08:00`).toISOString(),
        status: ok ? (input.dryRun ? 'READY' : 'CREATED') : given.status,
        message: given?.message ?? (given?.status === 'CONFLICT' ? '與現有時段重疊' : null),
        conflictSlotIds: [],
        conflictScheduleIds: [],
        createdSlotId: ok && !input.dryRun ? `new-${it.startTime}` : null,
      }
    })
    const okCount = items.filter((i) => i.status === 'READY' || i.status === 'CREATED').length
    return { dryRun: input.dryRun, items, okCount, failedCount: items.length - okCount }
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

function setup({ slots = [] as AdminSlot[], host = createHost() } = {}) {
  servicesMock.mockResolvedValue(SERVICES)
  slotsMock.mockResolvedValue(slots)
  const view = renderWithProviders(<BatchPanel host={host} state={{ mode: 'batch', date: DATE }} />)
  return { ...view, host }
}

const lastPreview = (host: Host) => host.setPreview.mock.lastCall?.[0] as CalendarPreview | null | undefined
const submitButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /建立.*時段/ })
const valueOf = (el: HTMLElement) => (el as HTMLInputElement | HTMLSelectElement).value
const checked = (el: HTMLElement) => (el as HTMLInputElement).checked

describe('BatchPanel', () => {
  it('沒有參考時段時使用預設值：09:00–17:00、每段 1 小時、名額 1、中午休息、一般服務', async () => {
    respondBatch()
    setup()

    expect(valueOf(await screen.findByLabelText('日期'))).toBe(DATE)
    expect(screen.getByRole('button', { name: '‹ 12 月 29 日（二）' })).toBeTruthy()
    expect(valueOf(screen.getByLabelText('開始'))).toBe('09:00')
    expect(valueOf(screen.getByLabelText('結束'))).toBe('17:00')
    // 結束選項只列開始之後的時間、不帶長度；長度寫在下方
    const endOptions = [...(screen.getByLabelText('結束') as HTMLSelectElement).options].map((o) => o.textContent)
    expect(endOptions[0]).toBe('09:05')
    expect(endOptions).toContain('17:00')
    expect(endOptions.some((t) => t?.includes('（'))).toBe(false)
    expect(screen.getByText('共 8 小時')).toBeTruthy()
    expect(valueOf(screen.getByLabelText('每段長度'))).toBe('60')
    expect(valueOf(screen.getByLabelText('每段名額'))).toBe('1')
    expect(checked(screen.getByRole('checkbox', { name: '中午休息' }))).toBe(true)
    expect(valueOf(screen.getByRole('combobox', { name: '休息開始' }))).toBe('12:00')
    expect(valueOf(screen.getByRole('combobox', { name: '休息結束' }))).toBe('13:00')
    expect(checked(screen.getByRole('checkbox', { name: '補運祭改' }))).toBe(true)
    expect(checked(screen.getByRole('checkbox', { name: '收驚' }))).toBe(true)
    expect(checked(screen.getByRole('checkbox', { name: '天赦日補運' }))).toBe(false)
    expect(checked(screen.getByRole('checkbox', { name: '開放預約' }))).toBe(true)
    expect(screen.queryByText('未儲存')).toBeNull()

    expect(screen.getByText('共 7 段：09:00、10:00、11:00、13:00、14:00、15:00、16:00')).toBeTruthy()
    expect(submitButton().textContent).toBe('建立 7 個時段')
    expect(submitButton().disabled).toBe(false)

    // 參考時段：這天往前查
    expect(slotsMock).toHaveBeenCalledWith({ from: '2026-10-30', to: DATE }, expect.anything())
    // 後端預覽（dryRun）
    await waitFor(() => expect(batchMock).toHaveBeenCalled())
    expect(batchMock.mock.calls[0][0]).toMatchObject({
      date: DATE,
      dryRun: true,
      capacity: 1,
      isOpen: true,
      serviceIds: ['svc-a', 'svc-b'],
    })
    expect(batchMock.mock.calls[0][0].items).toHaveLength(7)
  })

  it('這天已有時段時沿用第一個時段的長度、名額與服務', async () => {
    respondBatch()
    setup({
      slots: [
        slot('s-late', DATE, '15:00', '16:00', { capacity: 5 }),
        slot('s-first', DATE, '08:00', '08:30', { capacity: 3, services: [{ id: 'svc-c', code: 'svc-c', name: '天赦日補運' }] }),
        slot('s-old', '2026-12-20', '10:00', '10:45', { capacity: 2 }),
      ],
    })

    expect(valueOf(await screen.findByLabelText('每段長度'))).toBe('30')
    expect(valueOf(screen.getByLabelText('每段名額'))).toBe('3')
    expect(checked(screen.getByRole('checkbox', { name: '天赦日補運' }))).toBe(true)
    expect(checked(screen.getByRole('checkbox', { name: '補運祭改' }))).toBe(false)
  })

  it('這天沒有時段時沿用之前最近的時段', async () => {
    respondBatch()
    setup({
      slots: [slot('s-older', '2026-12-10', '10:00', '11:30', { capacity: 4 }), slot('s-recent', '2026-12-20', '14:00', '14:45', { capacity: 2 })],
    })

    expect(valueOf(await screen.findByLabelText('每段長度'))).toBe('45')
    expect(valueOf(screen.getByLabelText('每段名額'))).toBe('2')
  })

  it('後端檢查出重疊的段不會建立，並把預覽交給日曆', async () => {
    respondBatch({ '11:00': { status: 'CONFLICT' }, '14:00': { status: 'CONFLICT' } })
    const { host } = setup()

    expect(await screen.findByText('11:00、14:00 跟現有時段或內部行程重疊，不會建立')).toBeTruthy()
    expect(screen.getByText('共 5 段：09:00、10:00、13:00、15:00、16:00')).toBeTruthy()
    expect(submitButton().textContent).toBe('建立 5 個時段')

    await waitFor(() => {
      const preview = lastPreview(host)
      expect(preview).toMatchObject({ kind: 'batch', date: DATE })
      if (preview?.kind !== 'batch') throw new Error('not batch')
      expect(preview.items).toHaveLength(7)
      expect(preview.items.filter((i) => !i.ok).map((i) => i.startTime)).toEqual(['11:00', '14:00'])
      expect(preview.items[0]).toEqual({ startTime: '09:00', endTime: '10:00', ok: true })
    })
  })

  it('時間已過的段顯示後端的說明', async () => {
    respondBatch({ '09:00': { status: 'INVALID', message: '時間已過，不能建立' } })
    setup()

    expect(await screen.findByText('09:00：時間已過，不能建立')).toBeTruthy()
    expect(screen.getByText('共 6 段：10:00、11:00、13:00、14:00、15:00、16:00')).toBeTruthy()
  })

  it('改休息開始時休息結束跟著移動，段落重新計算', async () => {
    respondBatch()
    const { user, host } = setup()
    await screen.findByLabelText('日期')

    await user.selectOptions(screen.getByRole('combobox', { name: '休息開始' }), '12:30')
    expect(valueOf(screen.getByRole('combobox', { name: '休息結束' }))).toBe('13:30')
    // 09–12 三段；12:00 那段碰到休息 → 從 13:30 起：13:30、14:30、15:30
    expect(screen.getByText('共 6 段：09:00、10:00、11:00、13:30、14:30、15:30')).toBeTruthy()
    expect(screen.getByText('未儲存')).toBeTruthy()
    await waitFor(() => expect(host.setDirty).toHaveBeenLastCalledWith(true))
  })

  it('取消中午休息、改每段長度', async () => {
    respondBatch()
    const { user } = setup()
    await screen.findByLabelText('日期')

    await user.click(screen.getByRole('checkbox', { name: '中午休息' }))
    expect(screen.queryByRole('combobox', { name: '休息開始' })).toBeNull()
    await user.selectOptions(screen.getByLabelText('每段長度'), '120')
    expect(screen.getByText('共 4 段：09:00、11:00、13:00、15:00')).toBeTruthy()
  })

  it('結束不晚於開始、或全部重疊時不能建立', async () => {
    respondBatch(Object.fromEntries(['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'].map((t) => [t, { status: 'CONFLICT' as const }])))
    const { user } = setup()

    expect(await screen.findByText('沒有可以建立的時段')).toBeTruthy()
    expect(submitButton().disabled).toBe(true)
    expect(submitButton().textContent).toBe('建立時段')

    await user.selectOptions(screen.getByLabelText('開始'), '18:00')
    expect(screen.getByText('結束要晚於開始')).toBeTruthy()
    expect(submitButton().disabled).toBe(true)
  })

  it('建立：只送可以建立的段，提示訊息可復原（一次刪除剛建立的時段），回到這天', async () => {
    respondBatch({ '11:00': { status: 'CONFLICT' } })
    bulkDeleteMock.mockResolvedValue({ deletedIds: [], skipped: [] })
    const { user, host } = setup()
    await screen.findByText('11:00 跟現有時段或內部行程重疊，不會建立')

    await user.click(screen.getByRole('button', { name: '名額加一' }))
    await user.click(screen.getByRole('checkbox', { name: '開放預約' }))
    await user.click(submitButton())

    await waitFor(() => expect(host.notify).toHaveBeenCalled())
    const real = batchMock.mock.calls.find(([input]) => !input.dryRun)?.[0]
    expect(real).toEqual({
      date: DATE,
      items: [
        { startTime: '09:00', endTime: '10:00' },
        { startTime: '10:00', endTime: '11:00' },
        { startTime: '13:00', endTime: '14:00' },
        { startTime: '14:00', endTime: '15:00' },
        { startTime: '15:00', endTime: '16:00' },
        { startTime: '16:00', endTime: '17:00' },
      ],
      capacity: 2,
      isOpen: false,
      serviceIds: ['svc-a', 'svc-b'],
      dryRun: false,
    })
    const [message, options] = host.notify.mock.calls[0]
    expect(message).toBe('已建立 12/29（二） 6 個時段')
    expect(host.setDirty).toHaveBeenLastCalledWith(false)
    expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: DATE })

    const ids = ['new-09:00', 'new-10:00', 'new-13:00', 'new-14:00', 'new-15:00', 'new-16:00']
    bulkDeleteMock.mockResolvedValue({ deletedIds: ids, skipped: [] })
    await options?.undo?.()
    expect(bulkDeleteMock).toHaveBeenCalledWith(ids)
  })

  it('復原時有時段已被預約：回報沒有刪除的數量', async () => {
    respondBatch()
    const { user, host } = setup()
    await screen.findByText('共 7 段：09:00、10:00、11:00、13:00、14:00、15:00、16:00')
    await user.click(submitButton())
    await waitFor(() => expect(host.notify).toHaveBeenCalled())

    bulkDeleteMock.mockResolvedValue({
      deletedIds: ['new-10:00'],
      skipped: [{ id: 'new-09:00', reason: 'IN_USE', message: '此時段有預約紀錄，不能刪除；可以改為關閉' }],
    })
    await expect(host.notify.mock.calls[0][1]?.undo?.()).rejects.toThrow('1 個時段已有預約紀錄，沒有刪除')
  })

  it('沒有勾選服務、名額不正確時顯示錯誤並聚焦第一個錯誤欄位，不送出', async () => {
    respondBatch()
    const { user } = setup()
    await screen.findByLabelText('日期')

    const capacity = screen.getByLabelText('每段名額')
    await user.clear(capacity)
    await user.type(capacity, '0')
    await user.click(screen.getByRole('checkbox', { name: '補運祭改' }))
    await user.click(screen.getByRole('checkbox', { name: '收驚' }))
    await user.click(submitButton())

    expect(await screen.findByText('名額請填 1～99')).toBeTruthy()
    expect(screen.getByText('請至少勾選一項服務')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(capacity))
    expect(batchMock.mock.calls.some(([input]) => !input.dryRun)).toBe(false)

    await user.clear(capacity)
    await user.type(capacity, '2')
    await user.click(submitButton())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: '補運祭改' })))
  })

  it('後端欄位錯誤顯示在對應欄位', async () => {
    respondBatch()
    const { user } = setup()
    await screen.findByText('共 7 段：09:00、10:00、11:00、13:00、14:00、15:00、16:00')
    batchMock.mockRejectedValueOnce(
      new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: '送出的資料有誤', fieldErrors: { serviceIds: '找不到服務' } }),
    )
    await user.click(submitButton())
    expect(await screen.findByText('找不到服務')).toBeTruthy()
  })

  it('日曆切到別天時只換日期，其他設定保留', async () => {
    respondBatch()
    servicesMock.mockResolvedValue(SERVICES)
    slotsMock.mockResolvedValue([])
    const host = createHost()
    function Harness() {
      const [date, setDate] = useState(DATE)
      return (
        <>
          <button type="button" onClick={() => setDate('2026-12-31')}>
            日曆點 12/31
          </button>
          <BatchPanel host={host} state={{ mode: 'batch', date }} />
        </>
      )
    }
    const { user } = renderWithProviders(<Harness />)
    await screen.findByLabelText('日期')
    await user.click(screen.getByRole('button', { name: '名額加一' }))

    await user.click(screen.getByRole('button', { name: '日曆點 12/31' }))
    expect(await screen.findByRole('button', { name: '‹ 12 月 31 日（四）' })).toBeTruthy()
    expect(valueOf(screen.getByLabelText('日期'))).toBe('2026-12-31')
    expect(valueOf(screen.getByLabelText('每段名額'))).toBe('2')
    await waitFor(() => expect(lastPreview(host)).toMatchObject({ kind: 'batch', date: '2026-12-31' }))
    await waitFor(() => expect(batchMock.mock.calls.some(([input]) => input.date === '2026-12-31' && input.capacity === 2)).toBe(true))
  })

  it('超過 96 段時不檢查也不能建立', async () => {
    respondBatch()
    planMock.mockImplementation(() => Array.from({ length: 97 }, (_, i) => ({ startTime: fromMin(i * 5), endTime: fromMin(i * 5 + 5) })))
    setup()

    expect(await screen.findByText('一次最多 96 個時段，請縮短時間或加長每段')).toBeTruthy()
    expect(submitButton().disabled).toBe(true)
    expect(submitButton().textContent).toBe('建立時段')
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(batchMock).not.toHaveBeenCalled()
  })

  it('返回與關閉', async () => {
    respondBatch()
    const { user, host } = setup()
    await screen.findByLabelText('日期')
    await user.click(screen.getByRole('button', { name: '‹ 12 月 29 日（二）' }))
    expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: DATE })
    await user.click(screen.getByRole('button', { name: '關閉編輯區' }))
    expect(host.close).toHaveBeenCalled()
  })

  it('背景重新取得服務失敗時表單保留（不換成錯誤畫面）', async () => {
    respondBatch()
    const { user, queryClient } = setup()
    await user.selectOptions(await screen.findByLabelText('每段長度'), '30')

    servicesMock.mockRejectedValue(new ApiError({ status: 503, code: 'HTTP_503', message: '系統暫時無法處理' }))
    await queryClient.invalidateQueries()
    await waitFor(() => expect(servicesMock).toHaveBeenCalledTimes(2))
    expect(valueOf(screen.getByLabelText('每段長度'))).toBe('30')
  })

  it('卸載時清除日曆預覽', async () => {
    respondBatch()
    const { host, unmount } = setup()
    await screen.findByLabelText('日期')
    await waitFor(() => expect(lastPreview(host)).toMatchObject({ kind: 'batch' }))
    unmount()
    expect(host.setPreview).toHaveBeenLastCalledWith(null)
  })
})
