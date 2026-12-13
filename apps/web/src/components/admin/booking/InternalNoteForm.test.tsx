// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { updateAppointmentNotes } from '../../../hooks/admin/booking/api'
import { testAppointment } from '../../../test-support/appointments'
import { renderWithProviders } from '../../../test-support/render'
import InternalNoteForm from './InternalNoteForm'

vi.mock('../../../hooks/admin/booking/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/booking/api')>()),
  updateAppointmentNotes: vi.fn(),
}))

const updateMock = vi.mocked(updateAppointmentNotes)

afterEach(() => {
  cleanup()
  updateMock.mockReset()
})

const noteField = () => screen.getByLabelText(/^內部備註/)
const counterOf = (input: HTMLElement) => document.getElementById(`${input.id}-count`)
const errorOf = (input: HTMLElement) => document.getElementById(`${input.id}-error`)?.textContent ?? null

describe('InternalNoteForm 字數', () => {
  // 字數與後端 MaxLength 相同：emoji 算 1 字（見 lib/textLength），前後空白不計
  it('剛好 1000 個 emoji：字數顯示 1000／1000、不提示，送出去除前後空白的內容', async () => {
    const appointment = testAppointment()
    const note = '🙏'.repeat(1000)
    updateMock.mockResolvedValue({ ...appointment, internalNote: note, version: appointment.version + 1 })
    const { user } = renderWithProviders(<InternalNoteForm appointment={appointment} />)

    fireEvent.change(noteField(), { target: { value: `  ${note}\n` } })
    expect(counterOf(noteField())?.textContent).toBe('1000／1000')
    await user.click(screen.getByRole('button', { name: '儲存備註' }))
    expect(errorOf(noteField())).toBeNull()
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith(appointment.id, { expectedVersion: appointment.version, internalNote: note }))
  })

  it('1001 個 emoji：字數顯示超過，送出時提示且不呼叫 API', async () => {
    const { user } = renderWithProviders(<InternalNoteForm appointment={testAppointment()} />)

    fireEvent.change(noteField(), { target: { value: '❤️'.repeat(1001) } })
    expect(counterOf(noteField())?.textContent).toBe('1001／1000，已超過字數上限')
    await user.click(screen.getByRole('button', { name: '儲存備註' }))
    expect(errorOf(noteField())).toBe('內部備註請在 1000 字以內')
    expect(updateMock).not.toHaveBeenCalled()
  })
})
