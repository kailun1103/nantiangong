// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../lib/api/errors'
import { deleteContent } from '../../../hooks/admin/content/api'
import { ContentApiError } from '../../../hooks/admin/content/errors'
import { deferred } from '../../../test-support/fixtures'
import { renderWithProviders } from '../../../test-support/render'
import DeleteContentDialog, { type DeleteContentTarget } from './DeleteContentDialog'

vi.mock('../../../hooks/admin/content/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../hooks/admin/content/api')>()),
  deleteContent: vi.fn(),
}))

const deleteMock = vi.mocked(deleteContent)

afterEach(() => {
  cleanup()
  deleteMock.mockReset()
})

const TARGET: DeleteContentTarget = { id: 'evt-1', title: '中元普度', draftVersion: 4 }

function renderDialog(target: DeleteContentTarget | null = TARGET) {
  const handlers = { onClose: vi.fn(), onDeleted: vi.fn(), onStale: vi.fn() }
  const result = renderWithProviders(<DeleteContentDialog apiKind="EVENT" itemLabel="活動" target={target} {...handlers} />)
  return { ...result, ...handlers }
}

const dialog = () => screen.getByRole('dialog')
const confirmButton = () => within(dialog()).getByRole('button', { name: '永久刪除' })

describe('DeleteContentDialog 永久刪除', () => {
  it('沒有目標時不開啟；開啟時說明草稿與所有版本會永久移除、無法復原', () => {
    const { unmount } = renderDialog(null)
    expect(screen.queryByRole('dialog')).toBeNull()
    unmount()
    renderDialog()
    expect(screen.getByRole('dialog', { name: '刪除「中元普度」？' }).textContent).toContain(
      '這筆活動從沒發布過。刪除後，草稿和所有版本紀錄都會永久移除，無法復原。',
    )
  })

  it('沒有標題時以「未命名活動」稱呼', () => {
    renderDialog({ ...TARGET, title: '' })
    expect(screen.getByRole('dialog', { name: '刪除「未命名活動」？' })).toBeTruthy()
  })

  it('確認後以目前的草稿版本刪除，成功時通知呼叫端並顯示結果', async () => {
    deleteMock.mockResolvedValue(undefined)
    const { user, onDeleted, toast } = renderDialog()
    await user.click(confirmButton())
    expect(deleteMock).toHaveBeenCalledWith('EVENT', 'evt-1', 4)
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(TARGET))
    expect(toast.success).toHaveBeenCalledWith('已刪除', '「中元普度」已永久刪除。')
  })

  it('刪除中按鈕停用，「取消」不會關閉', async () => {
    const pending = deferred<void>()
    deleteMock.mockReturnValue(pending.promise)
    const { user, onClose } = renderDialog()
    await user.click(confirmButton())
    const busy = await within(dialog()).findByRole('button', { name: '處理中…' })
    expect(busy.hasAttribute('disabled')).toBe(true)
    expect(busy.getAttribute('aria-busy')).toBe('true')
    const cancel = within(dialog()).getByRole('button', { name: '取消' })
    expect(cancel.hasAttribute('disabled')).toBe(true)
    pending.resolve()
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '永久刪除' })).toBeTruthy())
    expect(onClose).not.toHaveBeenCalled()
  })

  it('「取消」關閉對話框，不刪除', async () => {
    const { user, onClose } = renderDialog()
    await user.click(within(dialog()).getByRole('button', { name: '取消' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(deleteMock).not.toHaveBeenCalled()
  })
})

describe('DeleteContentDialog 刪除失敗', () => {
  it('其他人剛修改過：說明原因並要求列表重新整理，對話框保持開啟', async () => {
    deleteMock.mockRejectedValue(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '版本衝突' }))
    const { user, onStale, onDeleted, toast } = renderDialog()
    await user.click(confirmButton())
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('這筆活動剛被其他人修改，列表已重新整理，請確認後再刪除。')
    expect(onStale).toHaveBeenCalledTimes(1)
    expect(onDeleted).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('仍被引用：列出引用來源並連到來源的編輯頁', async () => {
    deleteMock.mockRejectedValue(
      new ContentApiError(new ApiError({ status: 409, code: 'CONTENT_IN_USE', message: '這筆內容仍被其他內容引用，無法刪除。' }), {
        references: [
          { entryId: 'home-1', kind: 'HOME', title: '首頁', fieldPath: 'featuredEvents', label: '首頁・近期活動' },
          { entryId: 'svc-9', kind: 'SERVICE', title: '補運祭改', fieldPath: 'related', label: '服務「補運祭改」' },
        ],
      }),
    )
    const { user, onStale } = renderDialog()
    await user.click(confirmButton())
    const alert = await within(dialog()).findByRole('alert')
    expect(alert.textContent).toContain('這筆內容仍被其他內容引用，無法刪除。')
    const links = within(alert).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['首頁・近期活動', '/admin/content/home'],
      ['服務「補運祭改」', '/admin/content/services/svc-9'],
    ])
    expect(onStale).not.toHaveBeenCalled()
  })

  it('已被其他人刪除（404）：顯示原因並要求列表重新整理', async () => {
    deleteMock.mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: '找不到這筆資料，可能已被刪除或移動。' }))
    const { user, onStale } = renderDialog()
    await user.click(confirmButton())
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('找不到這筆資料，可能已被刪除或移動。')
    expect(onStale).toHaveBeenCalledTimes(1)
  })

  it('沒有權限：顯示原因，列表不需重新整理', async () => {
    deleteMock.mockRejectedValue(new ApiError({ status: 403, code: 'FORBIDDEN', message: 'Forbidden' }))
    const { user, onStale } = renderDialog()
    await user.click(confirmButton())
    expect((await within(dialog()).findByRole('alert')).textContent).toBe('沒有權限執行這個操作。')
    expect(onStale).not.toHaveBeenCalled()
  })
})
