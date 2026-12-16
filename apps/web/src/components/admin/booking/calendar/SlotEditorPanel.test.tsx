// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../../lib/api/errors'
import {
  bulkDeleteSlots,
  createSlot,
  deleteSlot,
  fetchBookingServices,
  fetchInternalSchedules,
  fetchSlot,
  fetchSlots,
  updateSlot,
} from '../../../../hooks/admin/booking/api'
import type { AdminBookingService, AdminSlot, AdminSlotDetail, InternalSchedule } from '../../../../hooks/admin/booking/types'
import { renderWithProviders } from '../../../../test-support/render'
import { SlotEditorPanel } from './SlotEditorPanel'
import type { PanelHost, SlotEditorPanelProps } from './types'

vi.mock('../../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../hooks/admin/booking/api')>()),
  fetchSlot: vi.fn(),
  fetchSlots: vi.fn(),
  fetchInternalSchedules: vi.fn(),
  fetchBookingServices: vi.fn(),
  createSlot: vi.fn(),
  updateSlot: vi.fn(),
  deleteSlot: vi.fn(),
  bulkDeleteSlots: vi.fn(),
}))

const api = {
  fetchSlot: vi.mocked(fetchSlot),
  fetchSlots: vi.mocked(fetchSlots),
  fetchInternalSchedules: vi.mocked(fetchInternalSchedules),
  fetchBookingServices: vi.mocked(fetchBookingServices),
  createSlot: vi.mocked(createSlot),
  updateSlot: vi.mocked(updateSlot),
  deleteSlot: vi.mocked(deleteSlot),
  bulkDeleteSlots: vi.mocked(bulkDeleteSlots),
}

// 台北今天 2026-12-16（三）；時段在 12/20（日）
const DAY = '2026-12-20'
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-16T04:00:00.000Z'))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  for (const mock of Object.values(api)) mock.mockReset()
})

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

const SERVICES = [service('svc-a', '補運祭改'), service('svc-b', '命盤論事'), service('svc-s', '天赦日補財庫', { specialDateOnly: true })]

function slot(id: string, startTime: string, endTime: string, extra: Partial<AdminSlot> = {}): AdminSlot {
  return {
    id,
    date: DAY,
    startTime,
    endTime,
    startsAt: `${DAY}T00:00:00.000Z`,
    endsAt: `${DAY}T01:00:00.000Z`,
    capacity: 3,
    isOpen: true,
    internalNote: null,
    services: [{ id: 'svc-a', code: 'svc-a', name: '補運祭改' }],
    activeCount: 0,
    remaining: 3,
    appointmentCount: 0,
    timeLocked: false,
    deletable: true,
    version: 4,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
}

function detail(base: AdminSlot, extra: Partial<AdminSlotDetail> = {}): AdminSlotDetail {
  return { ...base, activeAppointments: [], updatedBy: null, ...extra }
}

function schedule(extra: Partial<InternalSchedule> = {}): InternalSchedule {
  return {
    id: 'sch-1',
    title: '道長外出',
    note: null,
    allDay: false,
    date: DAY,
    startTime: '13:00',
    endTime: '17:00',
    startsAt: `${DAY}T05:00:00.000Z`,
    endsAt: `${DAY}T09:00:00.000Z`,
    version: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...extra,
  }
}

type HostMock = { [K in keyof PanelHost]: Mock<PanelHost[K]> }

function createHost(): HostMock {
  return { open: vi.fn(), close: vi.fn(), notify: vi.fn(), setDirty: vi.fn(), setPreview: vi.fn() }
}

interface Setup {
  daySlots?: AdminSlot[]
  schedules?: InternalSchedule[]
  slotDetail?: AdminSlotDetail
}

function setupApi({ daySlots = [], schedules = [], slotDetail }: Setup = {}) {
  api.fetchBookingServices.mockResolvedValue(SERVICES)
  api.fetchSlots.mockImplementation((query) => Promise.resolve(daySlots.filter((s) => s.date >= query.from && s.date <= query.to)))
  api.fetchInternalSchedules.mockImplementation((query) => Promise.resolve(schedules.filter((s) => s.date >= query.from && s.date <= query.to)))
  if (slotDetail) api.fetchSlot.mockResolvedValue(slotDetail)
}

/** 測試用工作區：可模擬使用者點日曆（改變 state） */
function Harness({ host, initial, next }: { host: PanelHost; initial: SlotEditorPanelProps['state']; next?: SlotEditorPanelProps['state'] }) {
  const [state, setState] = useState(initial)
  return (
    <>
      {next && (
        <button type="button" onClick={() => setState(next)}>
          模擬點日曆
        </button>
      )}
      <SlotEditorPanel host={host} state={state} />
    </>
  )
}

function renderPanel(state: SlotEditorPanelProps['state'], next?: SlotEditorPanelProps['state']) {
  const host = createHost()
  const result = renderWithProviders(<Harness host={host} initial={state} next={next} />)
  return { ...result, host }
}

const startSelect = () => screen.getByLabelText('開始') as HTMLSelectElement
const endSelect = () => screen.getByLabelText('結束') as HTMLSelectElement
const dateInput = () => screen.getByLabelText('日期') as HTMLInputElement
const capacityInput = () => screen.getByLabelText('名額') as HTMLInputElement
const submitButton = () => screen.getByRole('button', { name: /^(建立時段|儲存)$/ }) as HTMLButtonElement
const checkbox = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
const lastCall = <T,>(mock: Mock<(arg: T) => void>) => mock.mock.calls.at(-1)?.[0]

describe('SlotEditorPanel 新增', () => {
  it('沒有指定時間時接在當天最後一段之後，服務與名額沿用最近的時段，不算未儲存', async () => {
    setupApi({ daySlots: [slot('s1', '09:00', '10:00', { capacity: 2 }), slot('s2', '10:00', '11:00', { capacity: 3, services: [{ id: 'svc-b', code: 'svc-b', name: '命盤論事' }] })] })
    const { host } = renderPanel({ mode: 'new', date: DAY })

    await waitFor(() => expect(startSelect().value).toBe('11:00'))
    expect(screen.getByRole('heading', { name: '新增時段' })).toBeTruthy()
    expect(endSelect().value).toBe('12:00')
    expect(screen.getByText('共 1 小時')).toBeTruthy()
    expect(checkbox('命盤論事').checked).toBe(true)
    expect(checkbox('補運祭改').checked).toBe(false)
    expect(capacityInput().value).toBe('3')
    expect(dateInput().value).toBe(DAY)
    expect(dateInput().min).toBe('2026-12-16')
    expect(screen.queryByText('未儲存')).toBeNull()
    expect(lastCall(host.setDirty)).toBe(false)
    expect(lastCall(host.setPreview)).toEqual({ kind: 'slot', date: DAY, startTime: '11:00', endTime: '12:00' })
  })

  it('當天沒有時段時預設勾選一般服務、名額 1；特殊日服務收起來', async () => {
    setupApi()
    renderPanel({ mode: 'new', date: DAY, startTime: '14:00', endTime: '15:30' })
    await waitFor(() => expect(checkbox('補運祭改').checked).toBe(true))
    expect(checkbox('命盤論事').checked).toBe(true)
    expect(startSelect().value).toBe('14:00')
    expect(endSelect().value).toBe('15:30')
    expect(capacityInput().value).toBe('1')
    const details = screen.getByText('特殊日服務').closest('details')
    expect(details?.open).toBe(false)
  })

  it('改開始時間時結束跟著移動，保持原本長度；結束選單標出長度', async () => {
    setupApi()
    const { user, host } = renderPanel({ mode: 'new', date: DAY, startTime: '09:00', endTime: '10:30' })
    await waitFor(() => expect(checkbox('補運祭改').checked).toBe(true))
    await user.selectOptions(startSelect(), '13:00')
    expect(endSelect().value).toBe('14:30')
    expect(within(endSelect()).getByRole('option', { name: '14:30（1時30分）' })).toBeTruthy()
    expect(screen.getByText('未儲存')).toBeTruthy()
    expect(lastCall(host.setDirty)).toBe(true)
  })

  it('跟當天的時段重疊時提示，按「改成」移到下一個空檔', async () => {
    setupApi({ daySlots: [slot('s1', '09:00', '10:00'), slot('s2', '10:00', '11:00')] })
    const { user, host } = renderPanel({ mode: 'new', date: DAY, startTime: '09:30', endTime: '10:30' })
    const fix = await screen.findByRole('button', { name: '改成 11:00–12:00' })
    expect(screen.getByRole('button', { name: '09:00–10:00' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '10:00–11:00' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '10:00–11:00' }))
    expect(host.open).toHaveBeenLastCalledWith({ mode: 'slot', date: DAY, slotId: 's2' })

    expect(submitButton().disabled).toBe(true)
    expect(screen.getAllByText(/重疊/)).toHaveLength(1)

    await user.click(fix)
    expect(startSelect().value).toBe('11:00')
    expect(endSelect().value).toBe('12:00')
    expect(screen.queryByRole('button', { name: /^改成/ })).toBeNull()
    expect(submitButton().disabled).toBe(false)
  })

  it('已知跟內部行程重疊：訊息只出現一次、建立按鈕停用；改成空檔後恢復', async () => {
    setupApi({ daySlots: [slot('s1', '12:00', '13:00')], schedules: [schedule()] })
    const { user } = renderPanel({ mode: 'new', date: DAY, startTime: '14:00', endTime: '15:00' })
    const reason = await screen.findByText('跟內部行程重疊：道長外出 13:00–17:00')
    expect(screen.getAllByText(/內部行程/)).toHaveLength(1)
    expect(submitButton().disabled).toBe(true)
    expect(submitButton().getAttribute('aria-describedby')).toBe(reason.parentElement?.id)
    expect(startSelect().getAttribute('aria-invalid')).toBe('true')
    expect(startSelect().getAttribute('aria-describedby')).toContain(reason.parentElement?.id)

    await user.click(screen.getByRole('button', { name: '改成 17:00–18:00' }))
    expect(startSelect().value).toBe('17:00')
    expect(screen.queryByText(/內部行程/)).toBeNull()
    expect(submitButton().disabled).toBe(false)
    expect(startSelect().getAttribute('aria-invalid')).toBeNull()
    expect(api.createSlot).not.toHaveBeenCalled()
  })

  it('沒有勾服務時顯示錯誤並聚焦第一個服務', async () => {
    setupApi()
    const { user } = renderPanel({ mode: 'new', date: DAY, startTime: '09:00', endTime: '10:00' })
    await waitFor(() => expect(checkbox('補運祭改').checked).toBe(true))
    await user.click(checkbox('補運祭改'))
    await user.click(checkbox('命盤論事'))
    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(await screen.findByText('請至少選擇一項接受的服務')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(checkbox('補運祭改')))
    expect(checkbox('補運祭改').getAttribute('aria-describedby')).toBeTruthy()
  })

  it('建立後提示「已新增」附復原（刪除新時段），並回到這天的清單', async () => {
    setupApi()
    api.createSlot.mockResolvedValue(detail(slot('new-1', '09:00', '10:00', { version: 1 })))
    api.bulkDeleteSlots.mockResolvedValue({ deletedIds: ['new-1'], skipped: [] })
    const { user, host } = renderPanel({ mode: 'new', date: DAY, startTime: '09:00', endTime: '10:00' })
    await waitFor(() => expect(checkbox('補運祭改').checked).toBe(true))
    await user.type(screen.getByLabelText('內部說明'), ' 道長主持 ')
    await user.click(screen.getByRole('button', { name: '建立時段' }))

    await waitFor(() => expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: DAY }))
    expect(api.createSlot).toHaveBeenCalledWith({
      date: DAY,
      startTime: '09:00',
      endTime: '10:00',
      serviceIds: ['svc-a', 'svc-b'],
      capacity: 1,
      isOpen: true,
      internalNote: '道長主持',
    })
    expect(lastCall(host.setDirty)).toBe(false)
    const [message, options] = host.notify.mock.calls[0]
    expect(message).toBe('已新增 12/20（日） 09:00–10:00')
    await options?.undo?.()
    expect(api.bulkDeleteSlots).toHaveBeenCalledWith(['new-1'])
  })

  it('復原失敗（已有預約）時 undo 會拒絕，讓工作區顯示錯誤', async () => {
    setupApi()
    api.createSlot.mockResolvedValue(detail(slot('new-1', '09:00', '10:00')))
    api.bulkDeleteSlots.mockResolvedValue({ deletedIds: [], skipped: [{ id: 'new-1', reason: 'IN_USE', message: '此時段有預約紀錄，不能刪除；可以改為關閉' }] })
    const { user, host } = renderPanel({ mode: 'new', date: DAY, startTime: '09:00', endTime: '10:00' })
    await waitFor(() => expect(checkbox('補運祭改').checked).toBe(true))
    await user.click(screen.getByRole('button', { name: '建立時段' }))
    await waitFor(() => expect(host.notify).toHaveBeenCalled())
    await expect(host.notify.mock.calls[0][1]?.undo?.()).rejects.toThrow('此時段有預約紀錄')
  })

  it('伺服器仍回 SLOT_BLOCKED 時只顯示伺服器的訊息，改時間後清掉', async () => {
    setupApi()
    const message = '這段時間有內部行程：宮內大掃除 整天'
    api.createSlot.mockRejectedValue(new ApiError({ status: 409, code: 'SLOT_BLOCKED', message, fieldErrors: { startTime: message } }))
    const { user, host } = renderPanel({ mode: 'new', date: DAY, startTime: '09:00', endTime: '10:00' })
    await waitFor(() => expect(checkbox('補運祭改').checked).toBe(true))
    await user.click(submitButton())
    const shown = await screen.findByText(message)
    expect(screen.getAllByText(/內部行程/)).toHaveLength(1)
    expect(startSelect().getAttribute('aria-invalid')).toBe('true')
    expect(startSelect().getAttribute('aria-describedby')).toContain(shown.parentElement?.id)
    await waitFor(() => expect(document.activeElement).toBe(startSelect()))
    expect(submitButton().disabled).toBe(true)
    expect(host.open).not.toHaveBeenCalled()

    await user.selectOptions(startSelect(), '18:00')
    expect(screen.queryByText(message)).toBeNull()
    expect(submitButton().disabled).toBe(false)
  })

  it('點日曆換日期與時間時只同步這幾欄，保留其他欄位', async () => {
    setupApi()
    const { user } = renderPanel({ mode: 'new', date: DAY, startTime: '09:00', endTime: '10:00' }, { mode: 'new', date: '2026-12-21', startTime: '15:00', endTime: '16:00' })
    await waitFor(() => expect(checkbox('補運祭改').checked).toBe(true))
    await user.click(checkbox('命盤論事'))
    await user.clear(capacityInput())
    await user.type(capacityInput(), '4')

    await user.click(screen.getByRole('button', { name: '模擬點日曆' }))
    expect(dateInput().value).toBe('2026-12-21')
    expect(startSelect().value).toBe('15:00')
    expect(endSelect().value).toBe('16:00')
    expect(checkbox('命盤論事').checked).toBe(false)
    expect(capacityInput().value).toBe('4')
  })
})

describe('SlotEditorPanel 編輯', () => {
  const BOOKED = detail(slot('s1', '10:00', '11:00', { activeCount: 2, appointmentCount: 3, timeLocked: true, deletable: false, capacity: 3, internalNote: '道長主持' }), {
    activeAppointments: [
      {
        id: 'appt-1',
        reference: 'NT261216-ABCDE',
        participantName: '王小明',
        status: 'CONFIRMED',
        serviceId: 'svc-a',
        serviceName: '補運祭改',
        startTime: '10:00',
        endTime: '11:00',
        slotCount: 1,
      },
    ],
  })

  it('有預約紀錄：日期時間鎖住、名額下限提示、預約名單、不能刪除', async () => {
    setupApi({ daySlots: [BOOKED], slotDetail: BOOKED })
    renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    expect(await screen.findByRole('heading', { name: '10:00–11:00' })).toBeTruthy()
    expect(screen.getByText('已預約 2 人，名額 3')).toBeTruthy()
    expect(dateInput().disabled).toBe(true)
    expect(startSelect().disabled).toBe(true)
    expect(screen.getByText('已有預約紀錄，日期和時間不能改。')).toBeTruthy()
    expect(screen.getByText('不能少於已預約的 2 人')).toBeTruthy()
    expect(capacityInput().min).toBe('2')
    const list = screen.getByRole('region', { name: '預約名單' })
    expect(within(list).getByRole('link', { name: 'NT261216-ABCDE' }).getAttribute('href')).toBe('/admin/appointments/appt-1')
    expect(within(list).getByText('王小明')).toBeTruthy()
    expect(within(list).getByText('已確認')).toBeTruthy()
    expect(screen.getByText('有過預約紀錄，不能刪除。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '刪除' })).toBeNull()
  })

  it('名額減到已預約人數就不能再減；取消勾選有預約的服務時列出受影響的預約', async () => {
    setupApi({ daySlots: [BOOKED], slotDetail: BOOKED })
    const { user } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '10:00–11:00' })
    await user.click(screen.getByRole('button', { name: '名額減一' }))
    expect(capacityInput().value).toBe('2')
    expect((screen.getByRole('button', { name: '名額減一' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(checkbox('補運祭改'))
    expect(screen.getByText('這些預約用到取消勾選的服務，請先改期或取消：')).toBeTruthy()
  })

  it('儲存只送改過的欄位，提示「已儲存」；復原用儲存後的版本改回原值', async () => {
    const plain = detail(slot('s1', '10:00', '11:00', { version: 4 }))
    setupApi({ daySlots: [plain], slotDetail: plain })
    api.updateSlot.mockResolvedValueOnce({ ...plain, capacity: 4, version: 5 })
    api.updateSlot.mockResolvedValueOnce({ ...plain, version: 6 })
    const { user, host } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '10:00–11:00' })
    await user.click(screen.getByRole('button', { name: '名額加一' }))
    expect(screen.getByText('未儲存')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '儲存' }))

    await waitFor(() => expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: DAY }))
    expect(api.updateSlot).toHaveBeenCalledWith('s1', { expectedVersion: 4, capacity: 4 })
    const [message, options] = host.notify.mock.calls[0]
    expect(message).toBe('已儲存 12/20（日） 10:00–11:00')
    await options?.undo?.()
    expect(api.updateSlot).toHaveBeenLastCalledWith('s1', { expectedVersion: 5, capacity: 3 })
  })

  it('關閉有預約的時段時提示預約保留', async () => {
    setupApi({ daySlots: [BOOKED], slotDetail: BOOKED })
    api.updateSlot.mockResolvedValue({ ...BOOKED, isOpen: false, version: 5 })
    const { user, host } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '10:00–11:00' })
    await user.click(checkbox('開放預約'))
    await user.click(screen.getByRole('button', { name: '儲存' }))
    await waitFor(() => expect(host.notify).toHaveBeenCalled())
    expect(host.notify.mock.calls[0][0]).toBe('已儲存 12/20（日） 10:00–11:00（已關閉，2 筆預約保留）')
  })

  it('沒有修改時按儲存直接回到清單', async () => {
    const plain = detail(slot('s1', '10:00', '11:00'))
    setupApi({ daySlots: [plain], slotDetail: plain })
    const { user, host } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '10:00–11:00' })
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: DAY })
    expect(api.updateSlot).not.toHaveBeenCalled()
  })

  it('同時間有內部行程但時間沒改：只提示，不擋儲存', async () => {
    const plain = detail(slot('s1', '14:00', '15:00'))
    setupApi({ daySlots: [plain], slotDetail: plain, schedules: [schedule()] })
    renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    expect(await screen.findByText('同時間有內部行程：道長外出 13:00–17:00')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^改成/ })).toBeNull()
  })

  it('版本衝突時提示並可載入最新資料', async () => {
    const plain = detail(slot('s1', '10:00', '11:00'))
    setupApi({ daySlots: [plain], slotDetail: plain })
    api.updateSlot.mockRejectedValue(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '資料已被其他人更新' }))
    const { user } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '10:00–11:00' })
    await user.click(screen.getByRole('button', { name: '名額加一' }))
    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect((await screen.findByRole('alert')).textContent).toContain('這個時段剛被其他人更新')

    api.fetchSlot.mockResolvedValue({ ...plain, capacity: 6, version: 5 })
    await user.click(screen.getByRole('button', { name: '載入最新資料' }))
    await waitFor(() => expect(capacityInput().value).toBe('6'))
    expect(screen.queryByText('未儲存')).toBeNull()
  })

  it('複製到其他日期：切換到複製面板並帶這個時段', async () => {
    const plain = detail(slot('s1', '10:00', '11:00'))
    setupApi({ daySlots: [plain], slotDetail: plain })
    const { user, host } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '10:00–11:00' })
    await user.click(screen.getByRole('button', { name: '複製到其他日期' }))
    expect(host.open).toHaveBeenCalledWith({ mode: 'copy', date: DAY, slotIds: ['s1'] })
  })

  it('刪除：確認後提示「已刪除」附復原（重新建立），回到清單，不再取得已刪除的時段', async () => {
    const plain = detail(slot('s1', '10:00', '11:00', { internalNote: '加開', capacity: 2 }))
    setupApi({ daySlots: [plain], slotDetail: plain })
    api.deleteSlot.mockResolvedValue(undefined)
    api.createSlot.mockResolvedValue(detail(slot('s9', '10:00', '11:00')))
    const { user, host } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '10:00–11:00' })
    const fetchesBefore = api.fetchSlot.mock.calls.length

    await user.click(screen.getByRole('button', { name: '刪除' }))
    const dialog = screen.getByRole('dialog', { name: '刪除這個時段？' })
    expect(within(dialog).getByText('12/20（日） 10:00–11:00')).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: '刪除' }))

    await waitFor(() => expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: DAY }))
    expect(api.deleteSlot).toHaveBeenCalledWith('s1', 4)
    expect(api.fetchSlot.mock.calls.length).toBe(fetchesBefore)
    expect(screen.queryByText('找不到這個時段')).toBeNull()
    const [message, options] = host.notify.mock.calls[0]
    expect(message).toBe('已刪除 12/20（日） 10:00–11:00')
    await options?.undo?.()
    expect(api.createSlot).toHaveBeenCalledWith({
      date: DAY,
      startTime: '10:00',
      endTime: '11:00',
      serviceIds: ['svc-a'],
      capacity: 2,
      isOpen: true,
      internalNote: '加開',
    })
  })

  it('刪除失敗（有預約紀錄）時在對話框顯示原因', async () => {
    const plain = detail(slot('s1', '10:00', '11:00'))
    setupApi({ daySlots: [plain], slotDetail: plain })
    api.deleteSlot.mockRejectedValue(new ApiError({ status: 409, code: 'SLOT_IN_USE', message: '此時段有預約紀錄，不能刪除；可以改為關閉' }))
    const { user, host } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '10:00–11:00' })
    await user.click(screen.getByRole('button', { name: '刪除' }))
    const dialog = screen.getByRole('dialog', { name: '刪除這個時段？' })
    await user.click(within(dialog).getByRole('button', { name: '刪除' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('此時段有預約紀錄，不能刪除；可以改為關閉')
    expect(host.open).not.toHaveBeenCalled()
  })

  it('編輯中時段被別人刪除（重新取得回 404）：顯示找不到，不再回報未儲存、清掉日曆預覽', async () => {
    const base = slot('s1', '09:00', '10:00')
    setupApi({ daySlots: [base], slotDetail: detail(base) })
    const { user, host, queryClient } = renderPanel({ mode: 'slot', date: DAY, slotId: 's1' })
    await screen.findByRole('heading', { name: '09:00–10:00' })
    await user.click(screen.getByRole('button', { name: '名額加一' }))
    await waitFor(() => expect(lastCall(host.setDirty)).toBe(true))

    api.fetchSlot.mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: '找不到此時段' }))
    await queryClient.invalidateQueries()
    expect(await screen.findByRole('heading', { name: '找不到這個時段' })).toBeTruthy()
    expect(lastCall(host.setDirty)).toBe(false)
    expect(lastCall(host.setPreview)).toBeNull()
  })

  it('背景重新取得服務失敗時表單保留（不換成錯誤畫面）', async () => {
    setupApi()
    const { user, queryClient } = renderPanel({ mode: 'new', date: DAY, startTime: '09:00', endTime: '10:00' })
    await user.type(await screen.findByLabelText('內部說明'), '道長外出')

    api.fetchBookingServices.mockRejectedValue(new ApiError({ status: 503, code: 'HTTP_503', message: '系統暫時無法處理' }))
    await queryClient.invalidateQueries()
    await waitFor(() => expect(api.fetchBookingServices).toHaveBeenCalledTimes(2))
    expect((screen.getByLabelText('內部說明') as HTMLTextAreaElement).value).toBe('道長外出')
  })

  it('找不到時段時顯示訊息', async () => {
    setupApi()
    api.fetchSlot.mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: '找不到此時段' }))
    const { user, host } = renderPanel({ mode: 'slot', date: DAY, slotId: 'gone' })
    expect(await screen.findByRole('heading', { name: '找不到這個時段' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '‹ 12 月 20 日（日）' }))
    expect(host.open).toHaveBeenCalledWith({ mode: 'day', date: DAY })
    await user.click(screen.getByRole('button', { name: '關閉編輯區' }))
    expect(host.close).toHaveBeenCalled()
  })
})
