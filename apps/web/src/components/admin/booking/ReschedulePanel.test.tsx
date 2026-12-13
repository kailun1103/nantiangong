// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { fetchBookingServices, fetchSlots, rescheduleAppointment } from '../../../hooks/admin/booking/api'
import { testAppointment } from '../../../test-support/appointments'
import { renderWithProviders } from '../../../test-support/render'
import ReschedulePanel from './ReschedulePanel'

vi.mock('../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/booking/api')>()),
  fetchBookingServices: vi.fn(),
  fetchSlots: vi.fn(),
  rescheduleAppointment: vi.fn(),
}))

beforeEach(() => {
  // 沒有可選的時段：這裡只檢查原因欄位
  vi.mocked(fetchBookingServices).mockResolvedValue([])
  vi.mocked(fetchSlots).mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.mocked(fetchBookingServices).mockReset()
  vi.mocked(fetchSlots).mockReset()
  vi.mocked(rescheduleAppointment).mockReset()
})

const reasonField = () => screen.getByLabelText(/^改期原因/)
const counterOf = (input: HTMLElement) => document.getElementById(`${input.id}-count`)
const errorOf = (input: HTMLElement) => document.getElementById(`${input.id}-error`)?.textContent ?? null

function renderPanel() {
  return renderWithProviders(<ReschedulePanel appointment={testAppointment()} onClose={() => undefined} />)
}

describe('ReschedulePanel 改期原因字數', () => {
  // 字數與後端 MaxLength 相同：emoji 算 1 字（見 lib/textLength），前後空白不計
  it('剛好 500 個 emoji：字數顯示 500／500，送出時原因欄位不提示（只提示未選時段）', async () => {
    const { user } = renderPanel()
    fireEvent.change(reasonField(), { target: { value: ` ${'🙏'.repeat(500)} ` } })
    expect(counterOf(reasonField())?.textContent).toBe('500／500')

    await user.click(screen.getByRole('button', { name: '確認改期' }))
    expect(screen.getByText('請選擇新的時段')).toBeTruthy()
    expect(errorOf(reasonField())).toBeNull()
    expect(rescheduleAppointment).not.toHaveBeenCalled()
  })

  it('501 個 emoji：字數顯示超過，送出時提示「原因請在 500 字以內」', async () => {
    const { user } = renderPanel()
    fireEvent.change(reasonField(), { target: { value: '❤️'.repeat(501) } })
    expect(counterOf(reasonField())?.textContent).toBe('501／500，已超過字數上限')

    await user.click(screen.getByRole('button', { name: '確認改期' }))
    expect(errorOf(reasonField())).toBe('原因請在 500 字以內')
    expect(rescheduleAppointment).not.toHaveBeenCalled()
  })
})
