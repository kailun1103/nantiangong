// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { AdminBookingService, AdminSlotDetail } from '../../../hooks/admin/booking/types'
import { renderWithProviders } from '../../../test-support/render'
import SlotForm from './SlotForm'
import { emptySlotForm, slotToForm, type SlotFormErrors, type SlotFormValues } from './slotFormModel'

afterEach(cleanup)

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

const SERVICES = [service('svc-a', '補運祭改'), service('svc-b', '天赦日補運', { specialDateOnly: true, bookingEnabled: false })]

const SLOT: AdminSlotDetail = {
  id: 'slot-1',
  date: '2026-12-20',
  startTime: '10:00',
  endTime: '11:00',
  startsAt: '2026-12-20T02:00:00.000Z',
  endsAt: '2026-12-20T03:00:00.000Z',
  capacity: 3,
  isOpen: true,
  internalNote: null,
  services: [
    { id: 'svc-a', code: 'BUYUN', name: '補運祭改' },
    { id: 'svc-b', code: 'TIANSHE', name: '天赦日補運' },
  ],
  activeCount: 2,
  remaining: 1,
  appointmentCount: 2,
  timeLocked: false,
  version: 4,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  activeAppointments: [
    {
      id: 'appt-1',
      reference: 'NTG-0001',
      participantName: '王小明',
      status: 'CONFIRMED',
      serviceId: 'svc-a',
      serviceName: '補運祭改',
      startTime: '10:00',
      endTime: '11:00',
      slotCount: 1,
    },
  ],
  updatedBy: null,
}

interface Options {
  initial?: SlotFormValues
  slot?: AdminSlotDetail
  pending?: boolean
  serverErrors?: SlotFormErrors
  serverMessage?: string
}

function renderForm(options: Options = {}) {
  const onSubmit = vi.fn()
  const onDirtyChange = vi.fn()
  const result = renderWithProviders(
    <SlotForm
      initial={options.initial ?? emptySlotForm()}
      services={SERVICES}
      slot={options.slot}
      pending={options.pending ?? false}
      serverErrors={options.serverErrors}
      serverMessage={options.serverMessage}
      submitLabel="建立時段"
      onSubmit={onSubmit}
      onDirtyChange={onDirtyChange}
    />,
  )
  return { ...result, onSubmit, onDirtyChange }
}

const dateInput = () => screen.getByLabelText(/^日期/) as HTMLInputElement
const startInput = () => screen.getByRole('combobox', { name: /開始時間/ }) as HTMLInputElement
const endInput = () => screen.getByRole('combobox', { name: /結束時間/ }) as HTMLInputElement
const capacityInput = () => screen.getByRole('spinbutton', { name: /共同名額/ }) as HTMLInputElement
/** 欄位的錯誤訊息（FormField 以 aria-describedby 的第一個 id 指向錯誤） */
const errorOf = (input: HTMLElement) => document.getElementById(`${input.id}-error`)?.textContent ?? null

type User = ReturnType<typeof renderForm>['user']

async function typeTime(user: User, input: HTMLInputElement, text: string) {
  await user.click(input)
  await user.keyboard(text)
  await user.keyboard('{Enter}')
}

describe('SlotForm 必填與時間檢查', () => {
  it('空白送出：各欄位顯示錯誤、聚焦第一個錯誤欄位，不送出', async () => {
    const { user, onSubmit } = renderForm()
    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(errorOf(dateInput())).toBe('請選擇日期')
    expect(errorOf(startInput())).toBe('請填寫開始時間')
    expect(errorOf(endInput())).toBe('請填寫結束時間')
    expect(screen.getByText('請至少選擇一項接受的服務')).toBeTruthy()
    expect(dateInput().getAttribute('aria-invalid')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(dateInput()))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('結束時間必須晚於開始時間', async () => {
    const { user, onSubmit } = renderForm({ initial: { ...emptySlotForm('2026-12-20'), serviceIds: ['svc-a'] } })
    await typeTime(user, startInput(), '1000')
    await typeTime(user, endInput(), '0930')
    expect(endInput().value).toBe('09:30')
    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(errorOf(endInput())).toBe('結束時間必須晚於開始時間')
    expect(errorOf(startInput())).toBeNull()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('看不懂的時間輸入會提示並還原', async () => {
    const { user } = renderForm()
    await user.click(startInput())
    await user.keyboard('abc')
    await user.tab()
    expect(errorOf(startInput())).toBe('看不懂「abc」。可輸入 0930 或 09:30。')
    expect(startInput().value).toBe('')
  })

  it('修改有錯誤的欄位後，該欄錯誤即消失', async () => {
    const { user } = renderForm()
    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(screen.getByText('請至少選擇一項接受的服務')).toBeTruthy()
    await user.click(screen.getByRole('checkbox', { name: /補運祭改/ }))
    expect(screen.queryByText('請至少選擇一項接受的服務')).toBeNull()
    // 其他欄位的錯誤仍保留
    expect(errorOf(dateInput())).toBe('請選擇日期')
  })
})

describe('SlotForm 名額', () => {
  it.each([
    ['0', '名額至少為 1'],
    ['100', '名額最多 99'],
  ])('名額 %s：顯示「%s」', async (value, message) => {
    const { user, onSubmit } = renderForm({ initial: { ...emptySlotForm('2026-12-20'), start: '10:00', end: '11:00', serviceIds: ['svc-a'] } })
    fireEvent.change(capacityInput(), { target: { value } })
    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(errorOf(capacityInput())).toBe(message)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('預設名額 1，輸入框限制 1–99 的整數', () => {
    renderForm()
    const capacity = capacityInput()
    expect(capacity.value).toBe('1')
    expect(capacity.getAttribute('min')).toBe('1')
    expect(capacity.getAttribute('max')).toBe('99')
    expect(capacity.getAttribute('step')).toBe('1')
    expect(capacity.getAttribute('aria-required')).toBe('true')
  })

  it('編輯時名額不能低於目前的有效預約數', async () => {
    const { user, onSubmit } = renderForm({ initial: slotToForm(SLOT), slot: SLOT })
    expect(screen.getByText('目前有效預約 2 筆，名額不能低於此數。')).toBeTruthy()
    expect(capacityInput().getAttribute('min')).toBe('2')
    fireEvent.change(capacityInput(), { target: { value: '1' } })
    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(errorOf(capacityInput())).toBe('目前有 2 筆有效預約，名額不能低於 2')
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('SlotForm 內部說明字數', () => {
  it('表情符號算 1 個字（與後端相同）：字數顯示與檢查一致，剛好 500 字不顯示超過', () => {
    renderForm()
    const note = screen.getByLabelText(/^內部說明/)
    fireEvent.change(note, { target: { value: '🙏'.repeat(500) } })
    const counter = document.getElementById(`${note.id}-count`)
    expect(counter?.textContent).toBe('500／500')
    expect(counter?.className).not.toContain('text-vermilion')
    fireEvent.change(note, { target: { value: '🙏'.repeat(501) } })
    expect(counter?.textContent).toBe('501／500，已超過字數上限')
  })
})

describe('SlotForm 送出內容', () => {
  it('填妥後送出表單的值（服務多選、名額、開放狀態與內部說明）', async () => {
    const { user, onSubmit, onDirtyChange } = renderForm()
    fireEvent.change(dateInput(), { target: { value: '2026-12-20' } })
    await typeTime(user, startInput(), '9點半')
    await typeTime(user, endInput(), '1030')
    await user.click(screen.getByRole('checkbox', { name: /補運祭改/ }))
    await user.click(screen.getByRole('checkbox', { name: /天赦日補運/ }))
    fireEvent.change(capacityInput(), { target: { value: '2' } })
    await user.click(screen.getByRole('checkbox', { name: '開放民眾申請' }))
    await user.type(screen.getByLabelText(/^內部說明/), '道長外出')
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)

    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(onSubmit).toHaveBeenCalledWith({
      date: '2026-12-20',
      start: '09:30',
      end: '10:30',
      serviceIds: ['svc-a', 'svc-b'],
      capacity: '2',
      isOpen: false,
      note: '道長外出',
    })
  })

  it('改回原本的值時不再算有變更', async () => {
    const { user, onDirtyChange } = renderForm({ initial: slotToForm(SLOT), slot: SLOT })
    const checkbox = screen.getByRole('checkbox', { name: '開放民眾申請' })
    await user.click(checkbox)
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    await user.click(checkbox)
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
  })

  it('服務選項顯示開放狀態與特殊日標示', () => {
    renderForm()
    expect(screen.getByRole('checkbox', { name: /補運祭改/ }).closest('label')?.textContent).toContain('開放線上預約')
    expect(screen.getByRole('checkbox', { name: /天赦日補運/ }).closest('label')?.textContent).toContain('未開放線上預約・特殊日服務')
  })

  it('送出中按鈕停用並顯示「儲存中…」，不會重複送出', async () => {
    const { onSubmit } = renderForm({ pending: true, initial: { ...slotToForm(SLOT) } })
    const button = screen.getByRole('button', { name: '儲存中…' })
    expect(button.hasAttribute('disabled')).toBe(true)
    fireEvent.submit(button.closest('form') as HTMLFormElement)
    expect(onSubmit).not.toHaveBeenCalled()
  })
})

describe('SlotForm 編輯既有時段', () => {
  it('已有預約紀錄的時段鎖定日期與起訖時間，並說明改用預約改期', () => {
    renderForm({ initial: slotToForm(SLOT), slot: { ...SLOT, timeLocked: true } })
    expect(dateInput().disabled).toBe(true)
    expect(startInput().disabled).toBe(true)
    expect(endInput().disabled).toBe(true)
    expect(screen.getByText(/已有預約紀錄，日期與起訖時間不能修改/)).toBeTruthy()
  })

  it('取消勾選仍有有效預約的服務：列出受影響的預約並擋下送出', async () => {
    const { user, onSubmit } = renderForm({ initial: slotToForm(SLOT), slot: SLOT })
    expect(screen.queryByRole('note')).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: /補運祭改/ }))
    const note = screen.getByRole('note')
    expect(note.textContent).toContain('移除服務會影響以下有效預約，請先改期或取消：')
    const link = within(note).getByRole('link', { name: 'NTG-0001 王小明' })
    expect(link.getAttribute('href')).toBe('/admin/appointments/appt-1')
    expect(note.textContent).toContain('（補運祭改，已確認）')

    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(screen.getByText('有 1 筆有效預約使用被移除的服務，請先改期或取消這些預約')).toBeTruthy()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('原時段的服務已不在服務清單時仍列出，避免默默遺失', () => {
    renderForm({ initial: slotToForm(SLOT), slot: { ...SLOT, services: [...SLOT.services, { id: 'svc-old', code: 'OLD', name: '舊服務' }] } })
    expect(screen.getByText('舊服務（服務設定已不在清單中）')).toBeTruthy()
  })
})

describe('SlotForm 伺服器錯誤', () => {
  it('伺服器回傳的欄位錯誤顯示在欄位旁並聚焦；整體錯誤以 alert 顯示', async () => {
    function Harness() {
      const [serverErrors, setServerErrors] = useState<SlotFormErrors | undefined>()
      return (
        <SlotForm
          initial={{ ...emptySlotForm('2026-12-20'), start: '10:00', end: '11:00', serviceIds: ['svc-a'] }}
          services={SERVICES}
          pending={false}
          serverErrors={serverErrors}
          serverMessage={serverErrors ? '這個時間與其他時段重疊。' : undefined}
          submitLabel="建立時段"
          onSubmit={() => setServerErrors({ start: '與 10:30–11:30 的時段重疊' })}
        />
      )
    }
    const { user } = renderWithProviders(<Harness />)
    await user.click(screen.getByRole('button', { name: '建立時段' }))
    expect(errorOf(startInput())).toBe('與 10:30–11:30 的時段重疊')
    expect(screen.getByRole('alert').textContent).toBe('這個時間與其他時段重疊。')
    await waitFor(() => expect(document.activeElement).toBe(startInput()))
  })
})
