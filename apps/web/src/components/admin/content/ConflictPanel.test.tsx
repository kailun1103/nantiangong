// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, within } from '@testing-library/react'
import { ApiError } from '../../../lib/api/errors'
import { emulateBrowserFocus } from '../../../test-support/layout'
import { renderWithProviders } from '../../../test-support/render'
import ConflictPanel, { type ServerDraftSnapshot } from './ConflictPanel'

beforeEach(emulateBrowserFocus)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const LABELS = { title: '標題', location: '地點' }
const LOCAL = { title: '中元普度（新）', location: '本宮' }
const SERVER: ServerDraftSnapshot = {
  payload: { title: '中元普度', location: '本宮' },
  version: 5,
  updatedAt: '2026-12-11T06:30:00.000Z',
  updatedByName: '管理員甲',
}

interface Options {
  server?: ServerDraftSnapshot | null
  serverError?: unknown
  local?: unknown
  busy?: boolean
}

function renderPanel(options: Options = {}) {
  const handlers = { onRetryLoadServer: vi.fn(), onReload: vi.fn(), onOverwrite: vi.fn() }
  const result = renderWithProviders(
    <ConflictPanel
      server={options.server === undefined ? SERVER : options.server}
      serverError={options.serverError}
      local={options.local ?? LOCAL}
      labels={LABELS}
      busy={options.busy}
      {...handlers}
    />,
  )
  return { ...result, ...handlers }
}

describe('ConflictPanel 版本衝突', () => {
  it('以 alert 告知自動儲存已停止，列出伺服器最新草稿與逐欄差異', () => {
    renderPanel()
    const panel = screen.getByRole('alert', { name: '版本衝突：其他人已更新這份草稿，自動儲存已停止' })
    expect(panel.textContent).toContain('伺服器最新草稿：v5，管理員甲於 ')
    expect(panel.textContent).toContain('共 1 個欄位不同。')
    const diff = within(panel).getByText('標題').closest('li')
    expect(diff?.textContent).toContain('伺服器最新版本中元普度')
    expect(diff?.textContent).toContain('我的未存內容中元普度（新）')
    // 沒有差異的欄位不列出
    expect(within(panel).queryByText('地點')).toBeNull()
  })

  it('伺服器版本與自己的內容相同時，說明可直接重新載入', () => {
    renderPanel({ local: SERVER.payload })
    expect(screen.getByText('內容相同：伺服器版本與你的內容一致，可直接重新載入。')).toBeTruthy()
  })

  it('還在取得伺服器版本時，重新載入與覆寫都停用', () => {
    renderPanel({ server: null })
    expect(screen.getByRole('status').textContent).toContain('正在取得伺服器最新版本…')
    expect(screen.getByRole('button', { name: '重新載入伺服器版本' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: '以我的內容覆寫' }).hasAttribute('disabled')).toBe(true)
    // 仍可先複製自己的內容
    expect(screen.getByRole('button', { name: '複製我的內容' }).hasAttribute('disabled')).toBe(false)
  })

  it('取得伺服器版本失敗時顯示原因並可重試', async () => {
    const { user, onRetryLoadServer } = renderPanel({
      server: null,
      serverError: new ApiError({ status: 503, code: 'HTTP_503', message: '系統暫時無法處理，請稍後再試。' }),
    })
    expect(screen.getByText('無法取得伺服器最新版本：系統暫時無法處理，請稍後再試。')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '重試' }))
    expect(onRetryLoadServer).toHaveBeenCalledTimes(1)
  })

  it('儲存中（busy）時不能重新載入或覆寫', () => {
    renderPanel({ busy: true })
    expect(screen.getByRole('button', { name: '重新載入伺服器版本' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: '以我的內容覆寫' }).hasAttribute('disabled')).toBe(true)
  })
})

describe('ConflictPanel 使用者的選擇', () => {
  it('重新載入需要再確認；取消時不捨棄內容，焦點回到按鈕', async () => {
    const { user, onReload } = renderPanel()
    const trigger = screen.getByRole('button', { name: '重新載入伺服器版本' })
    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: '重新載入伺服器版本？' })
    expect(dialog.textContent).toContain('你在這個頁面尚未儲存的修改會被捨棄')
    await user.click(within(dialog).getByRole('button', { name: '取消' }))
    expect(onReload).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    await user.click(trigger)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '重新載入' }))
    expect(onReload).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('以自己的內容覆寫需要再確認', async () => {
    const { user, onOverwrite, onReload } = renderPanel()
    await user.click(screen.getByRole('button', { name: '以我的內容覆寫' }))
    const dialog = screen.getByRole('dialog', { name: '以你的內容覆寫？' })
    expect(dialog.textContent).toContain('伺服器上其他人剛儲存的修改會被你目前的內容取代')
    await user.click(within(dialog).getByRole('button', { name: '覆寫並儲存' }))
    expect(onOverwrite).toHaveBeenCalledTimes(1)
    expect(onReload).not.toHaveBeenCalled()
  })

  it('複製我的內容：以欄位名稱標示各欄寫入剪貼簿', async () => {
    const { user } = renderPanel()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    await user.click(screen.getByRole('button', { name: '複製我的內容' }))
    expect(writeText).toHaveBeenCalledWith('【標題】\n中元普度（新）\n\n【地點】\n本宮')
    expect(await screen.findByText('已複製到剪貼簿。')).toBeTruthy()
  })

  it('瀏覽器不允許寫入剪貼簿時，改為展開全文讓使用者自行複製', async () => {
    const { user } = renderPanel()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('denied', 'NotAllowedError'))
    const toggle = screen.getByRole('button', { name: '顯示我的內容全文' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await user.click(screen.getByRole('button', { name: '複製我的內容' }))
    expect(await screen.findByText('無法自動複製，請從下方全文自行選取複製。')).toBeTruthy()
    const text = screen.getByRole('textbox', { name: '我的未儲存內容全文' }) as HTMLTextAreaElement
    expect(text.value).toBe('【標題】\n中元普度（新）\n\n【地點】\n本宮')
    expect(text.readOnly).toBe(true)
    const expanded = screen.getByRole('button', { name: '隱藏我的內容全文' })
    expect(expanded.getAttribute('aria-expanded')).toBe('true')
    expect(expanded.getAttribute('aria-controls')).toBe(text.id)
  })
})
