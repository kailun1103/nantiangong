// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { updateProfile } from '../../../hooks/admin/accounts/api'
import { supervisorAdmin } from '../../../test-support/fixtures'
import { renderWithProviders } from '../../../test-support/render'
import ProfilePage from './ProfilePage'

vi.mock('../../../hooks/admin/accounts/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/accounts/api')>()),
  updateProfile: vi.fn(),
}))

const updateMock = vi.mocked(updateProfile)

afterEach(() => {
  cleanup()
  updateMock.mockReset()
})

// 顯示名稱字數與 API 相同：先 NFC 正規化，emoji、❤️ 算 1 字；e + U+0301 正規化後合併成 é（1 字）
const NAME_50 = `❤️${'😀'.repeat(48)}é`
const NAME_51 = `❤️${'😀'.repeat(49)}é`

const nameField = () => screen.getByRole('textbox', { name: /^顯示名稱/ })
const counterOf = (input: HTMLElement) => document.getElementById(`${input.id}-count`)
const errorOf = (input: HTMLElement) => document.getElementById(`${input.id}-error`)?.textContent ?? null

describe('個人設定：顯示名稱字數', () => {
  it('正規化後剛好 50 字：字數顯示 50／50、不提示並送出', async () => {
    updateMock.mockResolvedValue({ ...supervisorAdmin, displayName: NAME_50.normalize('NFC') })
    const { user } = renderWithProviders(ProfilePage)
    fireEvent.change(nameField(), { target: { value: ` ${NAME_50} ` } })
    expect(counterOf(nameField())?.textContent).toBe('50／50')

    await user.click(screen.getByRole('button', { name: '儲存顯示名稱' }))
    expect(errorOf(nameField())).toBeNull()
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1))
    expect(updateMock.mock.calls[0]?.[0]).toEqual({ displayName: NAME_50 })
  })

  it('正規化後 51 字：字數顯示超過，送出時提示且不呼叫 API', async () => {
    const { user } = renderWithProviders(ProfilePage)
    fireEvent.change(nameField(), { target: { value: NAME_51 } })
    expect(counterOf(nameField())?.textContent).toBe('51／50，已超過字數上限')

    await user.click(screen.getByRole('button', { name: '儲存顯示名稱' }))
    expect(errorOf(nameField())).toBe('顯示名稱請在 50 字以內')
    expect(updateMock).not.toHaveBeenCalled()
  })
})
