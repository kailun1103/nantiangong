// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { inviteAdminUser, type AdminUser } from '../../../hooks/admin/accounts/api'
import { renderWithProviders } from '../../../test-support/render'
import InviteDialog from './InviteDialog'

vi.mock('../../../hooks/admin/accounts/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/accounts/api')>()),
  inviteAdminUser: vi.fn(),
}))

const inviteMock = vi.mocked(inviteAdminUser)

afterEach(() => {
  cleanup()
  inviteMock.mockReset()
})

// 顯示名稱字數與 API 相同：先 NFC 正規化，emoji、❤️ 算 1 字；e + U+0301 正規化後合併成 é（1 字）
const NAME_50 = `❤️${'😀'.repeat(48)}é`
const NAME_51 = `❤️${'😀'.repeat(49)}é`

const nameField = () => screen.getByRole('textbox', { name: /^顯示名稱/ })
const counterOf = (input: HTMLElement) => document.getElementById(`${input.id}-count`)
const errorOf = (input: HTMLElement) => document.getElementById(`${input.id}-error`)?.textContent ?? null

function renderDialog() {
  return renderWithProviders(<InviteDialog open onClose={() => undefined} onInvited={() => undefined} onMailFailed={() => undefined} />)
}

function fill(displayName: string) {
  fireEvent.change(screen.getByRole('textbox', { name: /^Email/ }), { target: { value: 'staff@example.test' } })
  fireEvent.change(nameField(), { target: { value: displayName } })
}

describe('InviteDialog 只有一種身分', () => {
  it('不提供角色選擇，新帳號一律以管理員（SUPERVISOR）邀請', async () => {
    inviteMock.mockResolvedValue({ id: 'u-1', email: 'staff@example.test', displayName: '王小明' } as AdminUser)
    const { user } = renderDialog()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByText(/一般管理員|主管/)).toBeNull()
    expect(screen.getByText(/以管理員身分登入/)).toBeTruthy()
    fill('王小明')

    await user.click(screen.getByRole('button', { name: '送出邀請' }))
    await waitFor(() => expect(inviteMock).toHaveBeenCalledTimes(1))
    expect(inviteMock.mock.calls[0]?.[0]).toMatchObject({ role: 'SUPERVISOR' })
  })
})

describe('InviteDialog 顯示名稱字數', () => {
  it('正規化後剛好 50 字：字數顯示 50／50、不提示並送出', async () => {
    const invited = { id: 'u-1', email: 'staff@example.test', displayName: NAME_50.normalize('NFC') } as AdminUser
    inviteMock.mockResolvedValue(invited)
    const { user } = renderDialog()
    fill(` ${NAME_50} `)
    expect(counterOf(nameField())?.textContent).toBe('50／50')

    await user.click(screen.getByRole('button', { name: '送出邀請' }))
    expect(errorOf(nameField())).toBeNull()
    await waitFor(() => expect(inviteMock).toHaveBeenCalledTimes(1))
    expect(inviteMock.mock.calls[0]?.[0]).toEqual({ email: 'staff@example.test', displayName: NAME_50, role: 'SUPERVISOR' })
  })

  it('正規化後 51 字：字數顯示超過，送出時提示且不呼叫 API', async () => {
    const { user } = renderDialog()
    fill(NAME_51)
    expect(counterOf(nameField())?.textContent).toBe('51／50，已超過字數上限')

    await user.click(screen.getByRole('button', { name: '送出邀請' }))
    expect(errorOf(nameField())).toBe('顯示名稱請在 50 字以內')
    expect(inviteMock).not.toHaveBeenCalled()
  })
})
