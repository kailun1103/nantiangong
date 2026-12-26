// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../hooks/admin/booking/api'
import { testAppointment } from '../../../test-support/appointments'
import ToastProvider from '../ui/ToastProvider'
import EraseDataPanel from './EraseDataPanel'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function show(appointment: ReturnType<typeof testAppointment>) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <EraseDataPanel appointment={appointment} />
      </ToastProvider>
    </QueryClientProvider>,
  )
}

describe('EraseDataPanel', () => {
  it('進行中的預約不能刪除', () => {
    show(testAppointment({ status: 'CONFIRMED' }))
    expect(screen.queryByRole('button', { name: '刪除個人資料' })).toBeNull()
    expect(screen.getByText(/請先取消、不受理或完成/)).toBeTruthy()
  })

  it('經過確認才刪除，並帶上目前版本', async () => {
    const cancelled = testAppointment({ status: 'CANCELLED', version: 7 })
    const erase = vi.spyOn(api, 'eraseAppointment').mockResolvedValue({ ...cancelled, version: 8, erasedAt: '2026-12-26T00:00:00.000Z' })
    show(cancelled)
    await userEvent.click(screen.getByRole('button', { name: '刪除個人資料' }))
    expect(erase).not.toHaveBeenCalled()
    expect(screen.getByText(/刪除後無法復原/)).toBeTruthy()
    const buttons = screen.getAllByRole('button', { name: '刪除個人資料' })
    await userEvent.click(buttons[buttons.length - 1]!)
    await waitFor(() => expect(erase).toHaveBeenCalledWith(cancelled.id, { expectedVersion: 7 }))
  })
})
