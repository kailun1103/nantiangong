// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '../../../../lib/api/errors'
import { WorkspaceToasts } from './WorkspaceToasts'
import type { WorkspaceToast } from './useWorkspaceToasts'

afterEach(() => cleanup())

function Harness({ undo, onFocusLost, removeOpener = false }: { undo: () => Promise<void>; onFocusLost?: () => void; removeOpener?: boolean }) {
  const [toasts, setToasts] = useState<WorkspaceToast[]>([{ id: 1, message: '已刪除 12/22 09:00–10:00', undo }])
  const [notes, setNotes] = useState<string[]>([])
  return (
    <>
      {!(removeOpener && toasts.length === 0) && <button type="button">名額加一</button>}
      <input aria-label="內部說明" />
      <p data-testid="notes">{notes.join('／')}</p>
      <WorkspaceToasts
        toasts={toasts}
        onDismiss={(id) => setToasts((all) => all.filter((t) => t.id !== id))}
        notify={(message) => setNotes((all) => [...all, message])}
        onFocusLost={onFocusLost}
      />
    </>
  )
}

describe('WorkspaceToasts 復原', () => {
  it('Tab 到「復原」按下後，焦點回到原本的按鈕', async () => {
    const user = userEvent.setup()
    const undo = vi.fn(() => Promise.resolve())
    render(<Harness undo={undo} />)
    const opener = screen.getByRole('button', { name: '名額加一' })
    opener.focus()
    const undoButton = screen.getByRole('button', { name: '復原' })
    expect(undoButton.getAttribute('aria-keyshortcuts')).toBe('Control+Z Meta+Z')
    undoButton.focus()
    await user.keyboard('{Enter}')
    expect(undo).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: '復原' })).toBeNull()
    expect(document.activeElement).toBe(opener)
    await waitFor(() => expect(screen.getByTestId('notes').textContent).toBe('已復原'))
  })

  it('原本的元素已不在畫面上：交給工作區決定焦點', async () => {
    const user = userEvent.setup()
    const onFocusLost = vi.fn()
    render(<Harness undo={() => Promise.resolve()} onFocusLost={onFocusLost} removeOpener />)
    screen.getByRole('button', { name: '名額加一' }).focus()
    screen.getByRole('button', { name: '復原' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(onFocusLost).toHaveBeenCalledTimes(1))
  })

  it('Ctrl+Z 復原最新一則；焦點在文字欄位時不攔', async () => {
    const user = userEvent.setup()
    const undo = vi.fn(() => Promise.resolve())
    render(<Harness undo={undo} />)
    screen.getByRole('textbox', { name: '內部說明' }).focus()
    await user.keyboard('{Control>}z{/Control}')
    expect(undo).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '復原' })).toBeTruthy()

    screen.getByRole('button', { name: '名額加一' }).focus()
    await user.keyboard('{Control>}z{/Control}')
    expect(undo).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: '復原' })).toBeNull()
    await waitFor(() => expect(screen.getByTestId('notes').textContent).toBe('已復原'))
  })

  it('復原失敗時顯示原因', async () => {
    const user = userEvent.setup()
    render(<Harness undo={() => Promise.reject(new ApiError({ status: 409, code: 'SLOT_IN_USE', message: '1 個時段已有預約紀錄，沒有刪除' }))} />)
    screen.getByRole('button', { name: '名額加一' }).focus()
    await user.keyboard('{Meta>}z{/Meta}')
    await waitFor(() => expect(screen.getByTestId('notes').textContent).toBe('無法復原：1 個時段已有預約紀錄，沒有刪除'))
  })
})
