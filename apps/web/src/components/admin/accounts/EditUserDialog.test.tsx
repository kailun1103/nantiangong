// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { ApiError } from '../../../lib/api/errors'
import { updateAdminUser, type AdminUser } from '../../../hooks/admin/accounts/api'
import { renderWithProviders } from '../../../test-support/render'
import EditUserDialog from './EditUserDialog'

vi.mock('../../../hooks/admin/accounts/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/accounts/api')>()),
  updateAdminUser: vi.fn(),
}))

const updateMock = vi.mocked(updateAdminUser)

afterEach(() => {
  cleanup()
  updateMock.mockReset()
})

// 顯示名稱字數與 API 相同：先 NFC 正規化，emoji、❤️ 算 1 字；e + U+0301 正規化後合併成 é（1 字）
const NAME_50 = `❤️${'😀'.repeat(48)}é`
const NAME_51 = `❤️${'😀'.repeat(49)}é`

const USER: AdminUser = {
  id: '00000000-0000-4000-8000-000000000003',
  email: 'staff@example.test',
  displayName: '王小明',
  role: 'ADMIN',
  status: 'ACTIVE',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  invitation: null,
}

const nameField = () => screen.getByRole('textbox', { name: /^顯示名稱/ })
const counterOf = (input: HTMLElement) => document.getElementById(`${input.id}-count`)
const errorOf = (input: HTMLElement) => document.getElementById(`${input.id}-error`)?.textContent ?? null

function renderDialog() {
  return renderWithProviders(<EditUserDialog mode="displayName" user={USER} isSelf={false} onClose={() => undefined} onSaved={() => undefined} />)
}

describe('EditUserDialog 改為管理員', () => {
  it('舊的一般管理員：說明目前與改後的權限，沒有角色選單；確認後以 SUPERVISOR 更新', async () => {
    updateMock.mockResolvedValue({ ...USER, role: 'SUPERVISOR' })
    const onSaved = vi.fn()
    const { user } = renderWithProviders(<EditUserDialog mode="promote" user={USER} isSelf={false} onClose={() => undefined} onSaved={onSaved} />)
    expect(screen.getByRole('heading', { name: '改為管理員：王小明' })).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('目前：一般管理員（不能發布）')).toBeTruthy()
    expect(screen.getByText('改為：管理員')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '改為管理員' }))
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith(USER.id, { role: 'SUPERVISOR' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
  })

  it('已經是管理員：不呼叫 API，直接關閉', async () => {
    const onClose = vi.fn()
    const { user } = renderWithProviders(
      <EditUserDialog mode="promote" user={{ ...USER, role: 'SUPERVISOR' }} isSelf={false} onClose={onClose} onSaved={() => undefined} />,
    )
    await user.click(screen.getByRole('button', { name: '改為管理員' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('API 拒絕時對話框保持開啟並顯示原因', async () => {
    updateMock.mockRejectedValue(new ApiError({ status: 403, code: 'FORBIDDEN', message: '此操作限管理員使用' }))
    const { user } = renderWithProviders(<EditUserDialog mode="promote" user={USER} isSelf={false} onClose={() => undefined} onSaved={() => undefined} />)
    await user.click(screen.getByRole('button', { name: '改為管理員' }))
    expect((await screen.findByRole('alert')).textContent).toBe('此操作限管理員使用')
  })
})

describe('EditUserDialog 顯示名稱字數', () => {
  it('正規化後剛好 50 字：字數顯示 50／50、不提示並送出', async () => {
    updateMock.mockResolvedValue({ ...USER, displayName: NAME_50.normalize('NFC') })
    const { user } = renderDialog()
    fireEvent.change(nameField(), { target: { value: NAME_50 } })
    expect(counterOf(nameField())?.textContent).toBe('50／50')

    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(errorOf(nameField())).toBeNull()
    await waitFor(() => expect(updateMock).toHaveBeenCalledWith(USER.id, { displayName: NAME_50 }))
  })

  it('正規化後 51 字：字數顯示超過，送出時提示且不呼叫 API', async () => {
    const { user } = renderDialog()
    fireEvent.change(nameField(), { target: { value: NAME_51 } })
    expect(counterOf(nameField())?.textContent).toBe('51／50，已超過字數上限')

    await user.click(screen.getByRole('button', { name: '儲存' }))
    expect(errorOf(nameField())).toBe('顯示名稱請在 50 字以內')
    expect(updateMock).not.toHaveBeenCalled()
  })
})
