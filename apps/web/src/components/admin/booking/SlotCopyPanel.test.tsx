// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../lib/api/errors'
import { copySlot, type SlotCopyPayload } from '../../../hooks/admin/booking/api'
import type { AdminSlotDetail, SlotCopyItem, SlotCopyItemStatus, SlotCopyResult } from '../../../hooks/admin/booking/types'
import { deferred } from '../../../test-support/fixtures'
import { renderWithProviders } from '../../../test-support/render'
import SlotCopyPanel from './SlotCopyPanel'

vi.mock('../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/booking/api')>()),
  copySlot: vi.fn(),
}))

const copyMock = vi.mocked(copySlot)

// 台北今天固定為 2026-12-12（週六）；只替換 Date，計時器照常運作
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-12T04:00:00.000Z'))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  copyMock.mockReset()
})

// 來源時段：12/14（週一）10:00–11:00，名額 2，開放
const SOURCE: AdminSlotDetail = {
  id: 'slot-src',
  date: '2026-12-14',
  startTime: '10:00',
  endTime: '11:00',
  startsAt: '2026-12-14T02:00:00.000Z',
  endsAt: '2026-12-14T03:00:00.000Z',
  capacity: 2,
  isOpen: true,
  internalNote: '道長主持',
  services: [{ id: 'svc-a', code: 'BUYUN', name: '補運祭改' }],
  activeCount: 1,
  remaining: 1,
  appointmentCount: 1,
  timeLocked: true,
  version: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  activeAppointments: [],
  updatedBy: null,
}

function item(targetDate: string, status: SlotCopyItemStatus, extra: Partial<SlotCopyItem> = {}): SlotCopyItem {
  return {
    sourceSlotId: SOURCE.id,
    targetDate,
    startTime: '10:00',
    endTime: '11:00',
    startsAt: `${targetDate}T02:00:00.000Z`,
    endsAt: `${targetDate}T03:00:00.000Z`,
    status,
    message: null,
    conflictSlotIds: [],
    createdSlotId: null,
    ...extra,
  }
}

function result(items: SlotCopyItem[], dryRun: boolean): SlotCopyResult {
  const ok = items.filter((i) => i.status === (dryRun ? 'READY' : 'CREATED')).length
  return { dryRun, items, okCount: ok, failedCount: items.length - ok }
}

/** 預覽：每個日期都可建立，除非另外指定 */
function respond(statuses: Record<string, SlotCopyItemStatus | SlotCopyItem> = {}) {
  copyMock.mockImplementation((payload: SlotCopyPayload) => {
    const items = payload.targetDates.map((date) => {
      const given = statuses[date]
      const base = typeof given === 'object' ? given : item(date, given ?? 'READY')
      return payload.dryRun ? base : { ...base, status: base.status === 'READY' ? ('CREATED' as const) : base.status, createdSlotId: base.status === 'READY' ? `new-${date}` : null }
    })
    return Promise.resolve(result(items, payload.dryRun))
  })
}

function renderPanel() {
  return renderWithProviders(<SlotCopyPanel source={SOURCE} />)
}

const dateInput = () => screen.getByLabelText('加入日期') as HTMLInputElement
const weeksInput = () => screen.getByLabelText(/連續加入/) as HTMLInputElement
const addButtons = () => screen.getAllByRole('button', { name: '加入' })

function previewCalls(): SlotCopyPayload[] {
  return copyMock.mock.calls.map(([payload]) => payload).filter((payload) => payload.dryRun)
}

describe('SlotCopyPanel 加入日期', () => {
  it('說明會複製的設定（時刻、名額、開放狀態），並以來源的星期幾提供每週加入', () => {
    renderPanel()
    expect(screen.getByText(/以這個時段的設定（10:00–11:00、接受服務、名額 2、開放、內部說明）在其他日期建立新時段。不會複製任何預約。/)).toBeTruthy()
    expect(screen.getByText('或每週一連續加入')).toBeTruthy()
    expect(dateInput().getAttribute('min')).toBe('2026-12-12')
  })

  it('沒選日期或選了過去的日期時提示，不加入', async () => {
    const { user } = renderPanel()
    await user.click(addButtons()[0])
    expect(screen.getByRole('alert').textContent).toBe('請先選擇日期')
    expect(dateInput().getAttribute('aria-invalid')).toBe('true')

    fireEvent.change(dateInput(), { target: { value: '2026-12-11' } })
    await user.click(addButtons()[0])
    expect(screen.getByRole('alert').textContent).toBe('請選擇今天以後的日期')
    expect(copyMock).not.toHaveBeenCalled()
  })

  it('加入日期後先向後端預覽（dryRun），檢查中顯示提示，結果逐筆列出', async () => {
    const preview = deferred<SlotCopyResult>()
    copyMock.mockReturnValueOnce(preview.promise)
    const { user } = renderPanel()
    fireEvent.change(dateInput(), { target: { value: '2026-12-20' } })
    await user.click(addButtons()[0])
    expect(dateInput().value).toBe('')
    expect(copyMock).toHaveBeenCalledWith({ sourceSlotIds: ['slot-src'], targetDates: ['2026-12-20'], dryRun: true })
    expect(screen.getByRole('heading', { name: '預覽（1 個日期）' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('正在檢查與既有時段是否重疊…')
    expect(screen.getByRole('button', { name: '建立 0 個時段' }).hasAttribute('disabled')).toBe(true)

    preview.resolve(result([item('2026-12-20', 'READY')], true))
    const row = (await screen.findByText(/2026年12月20日（日） 10:00–11:00/)).closest('li') as HTMLElement
    expect(row.textContent).toContain('可建立')
    expect(screen.getByRole('button', { name: '建立 1 個時段' }).hasAttribute('disabled')).toBe(false)
  })

  it('每週加入：從來源之後的第一個同一天起連續 N 週', async () => {
    respond()
    const { user } = renderPanel()
    fireEvent.change(weeksInput(), { target: { value: '3' } })
    await user.click(addButtons()[1])
    await waitFor(() => expect(previewCalls()).toHaveLength(1))
    expect(previewCalls()[0].targetDates).toEqual(['2026-12-21', '2026-12-28', '2027-01-04'])
    expect(await screen.findByRole('button', { name: '建立 3 個時段' })).toBeTruthy()
  })

  it('來源時段已是過去：每週加入從今天之後的第一個同一天開始', async () => {
    respond()
    const { user } = renderWithProviders(<SlotCopyPanel source={{ ...SOURCE, date: '2026-11-30', startsAt: '2026-11-30T02:00:00.000Z', endsAt: '2026-11-30T03:00:00.000Z' }} />)
    fireEvent.change(weeksInput(), { target: { value: '2' } })
    await user.click(addButtons()[1])
    await waitFor(() => expect(previewCalls()).toHaveLength(1))
    expect(previewCalls()[0].targetDates).toEqual(['2026-12-14', '2026-12-21'])
  })

  it('週數超出 1～12 時提示', async () => {
    const { user } = renderPanel()
    fireEvent.change(weeksInput(), { target: { value: '13' } })
    await user.click(addButtons()[1])
    expect(screen.getByRole('alert').textContent).toBe('週數請填 1～12')
    fireEvent.change(weeksInput(), { target: { value: '0' } })
    await user.click(addButtons()[1])
    expect(screen.getByRole('alert').textContent).toBe('週數請填 1～12')
    expect(copyMock).not.toHaveBeenCalled()
  })

  it('同一個日期重複加入只算一次', async () => {
    respond()
    const { user } = renderPanel()
    for (let i = 0; i < 2; i += 1) {
      fireEvent.change(dateInput(), { target: { value: '2026-12-20' } })
      await user.click(addButtons()[0])
    }
    expect(await screen.findByRole('heading', { name: '預覽（1 個日期）' })).toBeTruthy()
  })

  it('可從預覽移除日期，移除後重新預覽', async () => {
    respond()
    const { user } = renderPanel()
    fireEvent.change(weeksInput(), { target: { value: '2' } })
    await user.click(addButtons()[1])
    await user.click(await screen.findByRole('button', { name: '移除 2026年12月21日（一）' }))
    await waitFor(() => expect(previewCalls().at(-1)?.targetDates).toEqual(['2026-12-28']))
    expect(await screen.findByRole('heading', { name: '預覽（1 個日期）' })).toBeTruthy()
  })
})

describe('SlotCopyPanel 建立', () => {
  it('只送出可建立的日期；重疊的日期標示並連到重疊的時段', async () => {
    respond({ '2026-12-28': item('2026-12-28', 'CONFLICT', { message: '與 10:30–11:30 重疊', conflictSlotIds: ['slot-x'] }) })
    const { user, toast } = renderPanel()
    fireEvent.change(weeksInput(), { target: { value: '3' } })
    await user.click(addButtons()[1])

    const conflictRow = (await screen.findByText(/2026年12月28日（一） 10:00–11:00/)).closest('li') as HTMLElement
    expect(conflictRow.textContent).toContain('時間重疊')
    expect(conflictRow.textContent).toContain('與 10:30–11:30 重疊')
    expect(within(conflictRow).getByRole('link', { name: '查看重疊時段' }).getAttribute('href')).toBe('/admin/slots/slot-x')
    expect(screen.getByText('重疊或無法建立的日期不會送出。')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '建立 2 個時段' }))
    await waitFor(() => expect(copyMock).toHaveBeenCalledWith({ sourceSlotIds: ['slot-src'], targetDates: ['2026-12-21', '2027-01-04'], dryRun: false }))
    const summary = await screen.findByRole('heading', { name: '逐筆結果：建立 2 筆' })
    const results = within(summary.parentElement as HTMLElement).getAllByRole('listitem')
    expect(results).toHaveLength(2)
    expect(within(results[0]).getByRole('link', { name: '查看' }).getAttribute('href')).toBe('/admin/slots/new-2026-12-21')
    expect(toast.success).toHaveBeenCalledWith('已建立 2 個時段', undefined)
    // 已建立的日期從待建立清單移除，只留下重疊的日期
    expect(await screen.findByRole('heading', { name: '預覽（1 個日期）' })).toBeTruthy()
  })

  it('部分日期建立失敗時逐筆說明，提示查看結果', async () => {
    copyMock.mockImplementation((payload: SlotCopyPayload) =>
      Promise.resolve(
        payload.dryRun
          ? result(payload.targetDates.map((date) => item(date, 'READY')), true)
          : result([item('2026-12-21', 'CREATED', { createdSlotId: 'new-1' }), item('2026-12-28', 'CONFLICT', { message: '剛有人建立了重疊的時段' })], false),
      ),
    )
    const { user, toast } = renderPanel()
    fireEvent.change(weeksInput(), { target: { value: '2' } })
    await user.click(addButtons()[1])
    await user.click(await screen.findByRole('button', { name: '建立 2 個時段' }))
    expect(await screen.findByRole('heading', { name: '逐筆結果：建立 1 筆，未建立 1 筆' })).toBeTruthy()
    expect(screen.getAllByText('剛有人建立了重疊的時段').length).toBeGreaterThan(0)
    expect(toast.success).toHaveBeenCalledWith('已建立 1 個時段', '部分日期未建立，請查看逐筆結果。')
  })

  it('建立失敗時顯示原因，日期保留可再試', async () => {
    copyMock.mockImplementation((payload: SlotCopyPayload) =>
      payload.dryRun
        ? Promise.resolve(result(payload.targetDates.map((date) => item(date, 'READY')), true))
        : Promise.reject(new ApiError({ status: 409, code: 'SLOT_OVERLAP', message: 'overlap' })),
    )
    const { user, toast } = renderPanel()
    fireEvent.change(dateInput(), { target: { value: '2026-12-20' } })
    await user.click(addButtons()[0])
    await user.click(await screen.findByRole('button', { name: '建立 1 個時段' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      '這個時間與其他時段重疊。所有時段共用同一組接待資源，請調整時間（前後相接可以）。',
    )
    expect(screen.getByRole('heading', { name: '預覽（1 個日期）' })).toBeTruthy()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('預覽失敗時顯示原因並可重試', async () => {
    respond()
    copyMock.mockRejectedValueOnce(new ApiError({ status: 503, code: 'HTTP_503', message: '系統暫時無法處理，請稍後再試。' }))
    const { user } = renderPanel()
    fireEvent.change(dateInput(), { target: { value: '2026-12-20' } })
    await user.click(addButtons()[0])
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('無法檢查這些日期：系統暫時無法處理，請稍後再試。')
    await user.click(within(alert).getByRole('button', { name: '重試' }))
    expect(await screen.findByRole('button', { name: '建立 1 個時段' })).toBeTruthy()
  })
})
