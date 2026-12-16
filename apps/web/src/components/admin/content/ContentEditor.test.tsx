// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../lib/api/errors'
import type { AdminRole } from '../../../lib/auth'
import { ContentApiError } from '../../../hooks/admin/content/errors'
import type { DraftSaveRequest } from '../../../hooks/admin/content/draftSaveQueue'
import { generalAdmin, supervisorAdmin } from '../../../test-support/fixtures'
import { emulateBrowserFocus } from '../../../test-support/layout'
import { renderWithProviders } from '../../../test-support/render'
import { hasUnsavedChanges } from '../ui/useUnsavedChangesPrompt'
import ContentEditor from './ContentEditor'
import type { ContentEntryApi } from './model/api'
import type { ContentEntryView, KindDefinition, KindFormProps } from './model/entry'
import type { EditorValue } from './model/payloads'
import type { EntryStatus } from './model/status'

/*
 * 內容編輯頁的外框：儲存、未存提醒、衝突處理與工作流程。
 * 各種內容的實際表單另有測試；這裡用最小的測試表單（標題、地點兩個欄位），
 * 避免長文編輯器（Tiptap）與選圖器影響外框行為的驗證。
 */

beforeEach(emulateBrowserFocus)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

interface NotePayload {
  title: string
  location: string
}

function NoteForm({ value, onChange, errors, readOnly }: KindFormProps<NotePayload>) {
  const set = (key: keyof NotePayload, next: string) => onChange({ ...value, payload: { ...value.payload, [key]: next } })
  return (
    <div>
      <label htmlFor="note-title">標題</label>
      <input
        id="note-title"
        value={value.payload.title}
        readOnly={readOnly}
        aria-invalid={errors.title ? true : undefined}
        aria-describedby={errors.title ? 'note-title-error' : undefined}
        onChange={(e) => set('title', e.target.value)}
      />
      {errors.title && <p id="note-title-error">{errors.title}</p>}
      <label htmlFor="note-location">地點</label>
      <input id="note-location" value={value.payload.location} readOnly={readOnly} onChange={(e) => set('location', e.target.value)} />
    </div>
  )
}

const definition: KindDefinition<NotePayload> = {
  kind: 'events',
  fieldLabels: { slug: '網址代稱', title: '標題', location: '地點' },
  titleOf: (payload) => payload.title,
  Form: NoteForm,
}

const PUBLISHED: EntryStatus = { published: true, everPublished: true, archived: false, hasUnpublishedChanges: false, review: 'none' }
const PATH = '/admin/content/events/evt-1'

function entryOf(overrides: Partial<ContentEntryView<NotePayload>> = {}): ContentEntryView<NotePayload> {
  return {
    id: 'evt-1',
    kind: 'events',
    slug: 'zhongyuan',
    slugEditable: false,
    singleton: false,
    title: '中元普度',
    draft: { title: '中元普度', location: '本宮' },
    draftVersion: 3,
    publishedPayload: null,
    publishedRevisionId: null,
    status: PUBLISHED,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-10T02:00:00.000Z',
    updatedByName: '管理員乙',
    booking: null,
    ...overrides,
  }
}

type SaveRequest = DraftSaveRequest<EditorValue<NotePayload>>

function createApi() {
  const saved = (request: SaveRequest, extra: Partial<ContentEntryView<NotePayload>> = {}) =>
    entryOf({ draft: request.payload.payload, draftVersion: request.expectedVersion + 1, updatedAt: '2026-12-12T03:00:00.000Z', ...extra })
  return {
    saveDraft: vi.fn((request: SaveRequest) => Promise.resolve(saved(request))),
    fetchLatest: vi.fn(() => Promise.resolve(entryOf())),
    publishCheck: vi.fn(() => Promise.resolve({ ok: true, unchanged: false, issues: [] })),
    impact: vi.fn(() => Promise.resolve({ futureActiveAppointments: null, references: [] })),
    publish: vi.fn((version: number) => Promise.resolve({ entry: entryOf({ draftVersion: version + 1 }), unchanged: false, message: '' })),
    unpublish: vi.fn(() => Promise.resolve(entryOf())),
    archive: vi.fn(() => Promise.resolve(entryOf())),
    unarchive: vi.fn(() => Promise.resolve(entryOf())),
    saved,
  } satisfies ContentEntryApi<NotePayload> & { saved: unknown }
}

/**
 * 模擬編輯頁：API 回傳的最新資料寫回 entry（實際頁面由查詢快取提供），
 * 發布、存檔後的狀態變化才會反映在畫面上。
 */
function EditorHarness({ initial, api }: { initial: ContentEntryView<NotePayload>; api: ContentEntryApi<NotePayload> }) {
  const [entry, setEntry] = useState(initial)
  const [cached] = useState<ContentEntryApi<NotePayload>>(() => {
    const track =
      <A extends unknown[]>(call: (...args: A) => Promise<ContentEntryView<NotePayload>>) =>
      async (...args: A) => {
        const next = await call(...args)
        setEntry(next)
        return next
      }
    return {
      ...api,
      saveDraft: track(api.saveDraft),
      unpublish: track(api.unpublish),
      archive: track(api.archive),
      unarchive: track(api.unarchive),
      publish: async (version) => {
        const outcome = await api.publish(version)
        setEntry(outcome.entry)
        return outcome
      },
    }
  })
  return <ContentEditor definition={definition} entry={entry} api={cached} />
}

function renderEditor(options: { entry?: ContentEntryView<NotePayload>; role?: AdminRole; api?: ReturnType<typeof createApi> } = {}) {
  const api = options.api ?? createApi()
  const result = renderWithProviders(<EditorHarness initial={options.entry ?? entryOf()} api={api} />, {
    path: PATH,
    admin: options.role === 'ADMIN' ? generalAdmin : supervisorAdmin,
    routes: [{ path: `${PATH}/revisions`, Component: () => <h1>版本紀錄頁</h1> }],
  })
  return { ...result, api }
}

const titleInput = () => screen.getByRole('textbox', { name: '標題' }) as HTMLInputElement
const saveButton = () => screen.getAllByRole('button', { name: '儲存' })[0]
/** 儲存狀態（側欄與手機底部列各一份，內容相同） */
const saveStatus = () => screen.getAllByRole('status').find((el) => el.getAttribute('aria-live') === 'polite' && /儲存/.test(el.textContent ?? ''))?.textContent ?? ''

describe('ContentEditor 儲存', () => {
  it('載入後顯示標題、草稿版本與「已儲存」；輸入後變成「尚未儲存」', async () => {
    const { user } = renderEditor()
    expect(screen.getByRole('heading', { name: '中元普度', level: 1 })).toBeTruthy()
    expect(screen.getByText(/草稿 v3/)).toBeTruthy()
    expect(saveStatus()).toContain('已儲存')
    await user.type(titleInput(), '法會')
    expect(saveStatus()).toContain('尚未儲存')
    // 頁首標題跟著表單內容
    expect(screen.getByRole('heading', { name: '中元普度法會', level: 1 })).toBeTruthy()
  })

  it('按「儲存」立即送出並建立版本紀錄（checkpoint），成功後更新版本與狀態', async () => {
    const { user, api, toast } = renderEditor()
    await user.type(titleInput(), '法會')
    await user.click(saveButton())
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(1))
    expect(api.saveDraft).toHaveBeenCalledWith({
      payload: { slug: 'zhongyuan', payload: { title: '中元普度法會', location: '本宮' } },
      expectedVersion: 3,
      checkpoint: true,
    })
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('已儲存', '已建立這份草稿的版本紀錄。'))
    expect(saveStatus()).toContain('已儲存')
    expect(screen.getByText(/草稿 v4/)).toBeTruthy()
  })

  it('儲存失敗（欄位驗證）：欄位標示錯誤並聚焦，狀態顯示失敗與重試，輸入保留', async () => {
    const api = createApi()
    api.saveDraft.mockRejectedValueOnce(
      new ContentApiError(new ApiError({ status: 400, code: 'VALIDATION_ERROR', message: '資料有誤' }), {
        fieldErrors: { payload: { title: ['標題不可空白'] } },
      }),
    )
    const { user } = renderEditor({ api })
    await user.clear(titleInput())
    await user.click(saveButton())
    expect(await screen.findByText('標題不可空白')).toBeTruthy()
    expect(titleInput().getAttribute('aria-invalid')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(titleInput()))
    expect(saveStatus()).toContain('儲存失敗')
    expect(titleInput().value).toBe('')

    // 「重試」以同樣的內容再送一次；成功後錯誤清除
    await user.click(screen.getAllByRole('button', { name: '重試' })[0])
    await waitFor(() => expect(screen.queryByText('標題不可空白')).toBeNull())
    expect(api.saveDraft).toHaveBeenCalledTimes(2)
    expect(api.saveDraft).toHaveBeenLastCalledWith(expect.objectContaining({ payload: { slug: 'zhongyuan', payload: { title: '', location: '本宮' } } }))
    expect(saveStatus()).toContain('已儲存')
  })

  it('封存的內容只能查看：顯示說明，儲存停用', () => {
    renderEditor({ entry: entryOf({ status: { ...PUBLISHED, published: false, archived: true } }) })
    expect(screen.getByText('這個活動已封存，內容只能查看。按「解除封存」後才能再編輯。')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: '儲存' }).every((button) => button.hasAttribute('disabled'))).toBe(true)
    expect(titleInput().readOnly).toBe(true)
  })

  it('後端仍帶著舊的送審標記：畫面不顯示送審相關字樣，存檔後也不提示「重新送審」', async () => {
    const api = createApi()
    api.saveDraft.mockImplementation((request) => Promise.resolve(api.saved(request, { status: { ...PUBLISHED, review: 'none' } })))
    const { user, toast } = renderEditor({
      api,
      entry: entryOf({ status: { ...PUBLISHED, review: 'pending', reviewRequestedVersion: 3, reviewRequestedByName: '管理員乙' } }),
    })
    expect(document.body.textContent).not.toMatch(/送審|待審/)
    expect(screen.getByRole('button', { name: '發布' }).hasAttribute('disabled')).toBe(false)
    await user.type(titleInput(), '（改）')
    await user.click(saveButton())
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('已儲存', '已建立這份草稿的版本紀錄。'))
    expect(document.body.textContent).not.toMatch(/送審|待審/)
  })
})

describe('ContentEditor 未儲存提醒', () => {
  it('有未儲存的輸入時，站內換頁先確認；選「留在這頁」保留內容，選「離開，不儲存」才換頁', async () => {
    const api = createApi()
    // 自動儲存送出後一直沒有回應：不論計時器是否已觸發，都仍是「未成功儲存」
    api.saveDraft.mockImplementation(() => new Promise(() => {}))
    const { user } = renderEditor({ api })
    expect(hasUnsavedChanges()).toBe(false)
    await user.type(titleInput(), '法會')
    expect(hasUnsavedChanges()).toBe(true)

    await user.click(screen.getByRole('link', { name: '版本紀錄' }))
    const dialog = await screen.findByRole('dialog', { name: '尚未儲存，確定要離開嗎？' })
    await user.click(within(dialog).getByRole('button', { name: '留在這頁' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(titleInput().value).toBe('中元普度法會')

    await user.click(screen.getByRole('link', { name: '版本紀錄' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '離開，不儲存' }))
    expect(await screen.findByRole('heading', { name: '版本紀錄頁' })).toBeTruthy()
  })

  it('有未儲存的輸入時，關閉或重新整理分頁由瀏覽器提示（beforeunload）', async () => {
    const api = createApi()
    api.saveDraft.mockImplementation(() => new Promise(() => {}))
    const { user } = renderEditor({ api })
    const clean = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(clean)
    expect(clean.defaultPrevented).toBe(false)

    await user.type(titleInput(), '法會')
    const dirty = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirty)
    expect(dirty.defaultPrevented).toBe(true)
  })

  it('沒有未儲存的輸入時直接換頁', async () => {
    const { user } = renderEditor()
    await user.click(screen.getByRole('link', { name: '版本紀錄' }))
    expect(await screen.findByRole('heading', { name: '版本紀錄頁' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('ContentEditor 版本衝突', () => {
  const conflict = () => new ContentApiError(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '草稿已被其他人更新' }), null)
  const serverEntry = entryOf({
    draft: { title: '中元普度（同事版）', location: '本宮大殿' },
    draftVersion: 5,
    updatedByName: '管理員甲',
    updatedAt: '2026-12-12T01:00:00.000Z',
  })

  async function triggerConflict(api: ReturnType<typeof createApi>) {
    api.saveDraft.mockRejectedValueOnce(conflict())
    api.fetchLatest.mockResolvedValue(serverEntry)
    const result = renderEditor({ api })
    await result.user.type(titleInput(), '法會')
    await result.user.click(saveButton())
    await screen.findByRole('alert', { name: /版本衝突/ })
    await screen.findByText(/伺服器最新草稿：v5，管理員甲/)
    return result
  }

  it('停止自動儲存，顯示伺服器版本與差異；儲存與發布、下架、封存都停用', async () => {
    const api = createApi()
    await triggerConflict(api)
    expect(api.fetchLatest).toHaveBeenCalledTimes(1)
    expect(saveStatus()).toContain('版本衝突，已停止自動儲存')
    expect(screen.getAllByRole('button', { name: '儲存' }).every((button) => button.hasAttribute('disabled'))).toBe(true)
    expect(screen.getByText('請先處理版本衝突。')).toBeTruthy()
    for (const name of ['發布', '下架', '封存']) expect(screen.getByRole('button', { name }).hasAttribute('disabled')).toBe(true)
    const panel = screen.getByRole('alert', { name: /版本衝突/ })
    expect(within(panel).getByText('標題').closest('li')?.textContent).toContain('中元普度（同事版）')
    expect(within(panel).getByText('地點').closest('li')?.textContent).toContain('本宮大殿')
  })

  it('選擇重新載入：表單換成伺服器版本，衝突畫面消失', async () => {
    const api = createApi()
    const { user, toast } = await triggerConflict(api)
    await user.click(screen.getByRole('button', { name: '重新載入伺服器版本' }))
    await user.click(within(screen.getByRole('dialog', { name: '重新載入伺服器版本？' })).getByRole('button', { name: '重新載入' }))
    await waitFor(() => expect(screen.queryByRole('alert', { name: /版本衝突/ })).toBeNull())
    expect(titleInput().value).toBe('中元普度（同事版）')
    expect((screen.getByRole('textbox', { name: '地點' }) as HTMLInputElement).value).toBe('本宮大殿')
    expect(screen.getByText(/草稿 v5/)).toBeTruthy()
    expect(saveStatus()).toContain('已儲存')
    expect(toast.show).toHaveBeenCalledWith({ title: '已重新載入伺服器版本', tone: 'info' })
    expect(api.saveDraft).toHaveBeenCalledTimes(1)
  })

  it('選擇以自己的內容覆寫：以伺服器最新版本為基準重新儲存自己的內容', async () => {
    const api = createApi()
    const { user, toast } = await triggerConflict(api)
    await user.click(screen.getByRole('button', { name: '以我的內容覆寫' }))
    await user.click(within(screen.getByRole('dialog', { name: '以你的內容覆寫？' })).getByRole('button', { name: '覆寫並儲存' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('已以你的內容覆寫並儲存'))
    expect(api.saveDraft).toHaveBeenLastCalledWith({
      payload: { slug: 'zhongyuan', payload: { title: '中元普度法會', location: '本宮' } },
      expectedVersion: 5,
      checkpoint: true,
    })
    expect(screen.queryByRole('alert', { name: /版本衝突/ })).toBeNull()
    expect(titleInput().value).toBe('中元普度法會')
  })
})

describe('ContentEditor 發布', () => {
  it('管理員：「發布」是主要操作，沒有「送審」按鈕', () => {
    renderEditor()
    expect(screen.getByRole('heading', { name: '發布', level: 2 })).toBeTruthy()
    expect(screen.getByRole('button', { name: '發布' }).className).toContain('btn-primary')
    expect(screen.queryByRole('button', { name: /送審/ })).toBeNull()
    expect(document.body.textContent).not.toMatch(/送審|待審/)
  })

  it('沒有發布權限的舊帳號（ADMIN）：可以編輯，但沒有發布、下架、封存，也沒有送審，並說明要改用管理員帳號', () => {
    renderEditor({ role: 'ADMIN' })
    expect(screen.getByText('這個帳號沒有發布權限，請改用管理員帳號發布。')).toBeTruthy()
    for (const name of [/送審/, '發布', '下架', '封存']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(titleInput().readOnly).toBe(false)
  })

  it('發布前先寫入尚未儲存的輸入，再以儲存後的版本發布', async () => {
    const { user, api, toast } = renderEditor()
    await user.type(titleInput(), '法會')
    await user.click(screen.getByRole('button', { name: '發布' }))
    const dialog = screen.getByRole('dialog', { name: '發布到官網' })
    await within(dialog).findByText(/檢查通過/)
    await user.click(within(dialog).getByRole('button', { name: '發布' }))
    await waitFor(() => expect(api.publish).toHaveBeenCalledWith(4))
    expect(api.saveDraft).toHaveBeenCalledTimes(1)
    expect(api.saveDraft.mock.calls[0][0].payload.payload.title).toBe('中元普度法會')
    expect(api.saveDraft.mock.invocationCallOrder[0]).toBeLessThan(api.publish.mock.invocationCallOrder[0])
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('已發布，官網已更新'))
  })

  it('草稿儲存失敗時不發布，對話框說明原因', async () => {
    const api = createApi()
    api.saveDraft.mockRejectedValue(new ApiError({ status: 503, code: 'HTTP_503', message: '系統暫時無法處理，請稍後再試。' }))
    const { user } = renderEditor({ api })
    await user.type(titleInput(), '法會')
    await user.click(screen.getByRole('button', { name: '發布' }))
    const dialog = screen.getByRole('dialog', { name: '發布到官網' })
    await within(dialog).findByText(/檢查通過/)
    await user.click(within(dialog).getByRole('button', { name: '發布' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('草稿尚未儲存成功，請先修正欄位或重試儲存。')
    expect(api.publish).not.toHaveBeenCalled()
  })

  it('發布成功後顯示結果；發布時版本衝突則轉為衝突處理', async () => {
    const api = createApi()
    api.publish.mockRejectedValueOnce(new ContentApiError(new ApiError({ status: 409, code: 'EDIT_CONFLICT', message: '版本衝突' }), null))
    const { user, toast } = renderEditor({ api })
    await user.click(screen.getByRole('button', { name: '發布' }))
    const dialog = screen.getByRole('dialog', { name: '發布到官網' })
    await within(dialog).findByText(/檢查通過/)
    await user.click(within(dialog).getByRole('button', { name: '發布' }))
    expect(await screen.findByRole('alert', { name: /版本衝突/ })).toBeTruthy()
    expect(api.publish).toHaveBeenCalledWith(3)
    expect(api.fetchLatest).toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
  })
})
