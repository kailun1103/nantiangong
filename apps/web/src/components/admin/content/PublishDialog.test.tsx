// @vitest-environment happy-dom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../lib/api/errors'
import { ContentApiError } from '../../../hooks/admin/content/errors'
import { deferred } from '../../../test-support/fixtures'
import { renderWithProviders } from '../../../test-support/render'
import PublishDialog from './PublishDialog'
import type { PublishCheck } from './WorkflowActions'

afterEach(cleanup)

const LABELS = { title: '標題', 'cover.mediaId': '封面圖片', summary: '摘要' }

interface Options {
  everPublished?: boolean
  itemTitle?: string
  loadPublishCheck?: () => Promise<PublishCheck>
  onPublish?: () => Promise<void>
}

function renderDialog(options: Options = {}) {
  const onClose = vi.fn()
  const onPublish = vi.fn(options.onPublish ?? (() => Promise.resolve()))
  const loadPublishCheck = vi.fn(options.loadPublishCheck ?? (() => Promise.resolve({ ok: true, unchanged: false, issues: [] })))
  const result = renderWithProviders(
    <PublishDialog
      open
      itemTitle={options.itemTitle}
      draftVersion={12}
      everPublished={options.everPublished ?? true}
      fieldLabels={LABELS}
      loadPublishCheck={loadPublishCheck}
      onPublish={onPublish}
      onClose={onClose}
    />,
  )
  return { ...result, onClose, onPublish, loadPublishCheck }
}

const publishButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: /^發布/ })

describe('PublishDialog 發布前檢查', () => {
  it('檢查進行中顯示載入狀態，發布按鈕停用', async () => {
    const check = deferred<PublishCheck>()
    renderDialog({ loadPublishCheck: () => check.promise })
    expect(screen.getByRole('dialog', { name: '發布到官網' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('正在檢查必要欄位、圖片、引用與連結…')
    expect(publishButton().hasAttribute('disabled')).toBe(true)
    check.resolve({ ok: true, unchanged: false, issues: [] })
    await waitFor(() => expect(publishButton().hasAttribute('disabled')).toBe(false))
  })

  it('檢查有問題時列出每個項目（以欄位名稱顯示），不能發布', async () => {
    renderDialog({
      loadPublishCheck: () =>
        Promise.resolve({
          ok: false,
          unchanged: false,
          issues: [
            { path: 'title', label: '標題', message: '必填' },
            { path: 'cover.mediaId', label: '封面圖片', message: '圖片仍在處理中' },
          ],
        }),
    })
    expect(await screen.findByText('發布前需要先處理以下 2 個項目：')).toBeTruthy()
    const items = within(screen.getByRole('dialog')).getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(['標題：必填', '封面圖片：圖片仍在處理中'])
    expect(publishButton().hasAttribute('disabled')).toBe(true)
    expect(screen.queryByText(/檢查通過/)).toBeNull()
  })

  it('草稿與公開版本相同時說明不會產生新版本', async () => {
    renderDialog({ loadPublishCheck: () => Promise.resolve({ ok: true, unchanged: true, issues: [] }) })
    expect(await screen.findByText('草稿與目前公開版本相同，已是目前版本；發布不會產生新版本。')).toBeTruthy()
    expect(screen.queryByText(/檢查通過/)).toBeNull()
  })

  it('第一次發布時提醒網址代稱會固定；指定項目名稱時顯示在標題', async () => {
    renderDialog({ everPublished: false, itemTitle: '中元普度' })
    expect(screen.getByRole('dialog', { name: '發布「中元普度」' })).toBeTruthy()
    expect(screen.getByText(/目前草稿（v12）會成為官網的公開版本/).textContent).toContain('這是第一次發布，發布後網址代稱（slug）會固定。')
    await screen.findByText('檢查通過：必要欄位、圖片、引用與連結都沒有問題。')
  })

  it('檢查失敗時顯示原因並可重試', async () => {
    let attempt = 0
    const { user, loadPublishCheck } = renderDialog({
      loadPublishCheck: () => {
        attempt += 1
        return attempt === 1
          ? Promise.reject(new ApiError({ status: 500, code: 'HTTP_500', message: '系統暫時無法處理，請稍後再試。' }))
          : Promise.resolve({ ok: true, unchanged: false, issues: [] })
      },
    })
    expect(await screen.findByText('無法取得檢查結果：系統暫時無法處理，請稍後再試。')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '重試' }))
    expect(await screen.findByText('檢查通過：必要欄位、圖片、引用與連結都沒有問題。')).toBeTruthy()
    expect(loadPublishCheck).toHaveBeenCalledTimes(2)
  })
})

describe('PublishDialog 發布', () => {
  it('按「發布」後顯示處理中，成功即關閉', async () => {
    const publishing = deferred<void>()
    const { user, onPublish, onClose } = renderDialog({ onPublish: () => publishing.promise })
    await screen.findByText(/檢查通過/)
    await user.click(publishButton())
    expect(onPublish).toHaveBeenCalledTimes(1)
    const busy = within(screen.getByRole('dialog')).getByRole('button', { name: '發布中…' })
    expect(busy.hasAttribute('disabled')).toBe(true)
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }).hasAttribute('disabled')).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
    publishing.resolve()
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  })

  it('後端以發布前檢查擋下時列出項目，對話框保持開啟', async () => {
    const blocked = new ContentApiError(new ApiError({ status: 422, code: 'PUBLISH_BLOCKED', message: '無法發布' }), {
      issues: [{ path: 'summary', category: 'REQUIRED', message: '請填寫摘要' }],
    })
    const { user, onClose } = renderDialog({ onPublish: () => Promise.reject(blocked) })
    await screen.findByText(/檢查通過/)
    await user.click(publishButton())
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('無法發布，請先處理：摘要：請填寫摘要')
    expect(onClose).not.toHaveBeenCalled()
    expect(publishButton().hasAttribute('disabled')).toBe(false)
  })

  it('沒有權限時說明這是主管限定的操作', async () => {
    const { user } = renderDialog({ onPublish: () => Promise.reject(new ApiError({ status: 403, code: 'FORBIDDEN', message: 'Forbidden' })) })
    await screen.findByText(/檢查通過/)
    await user.click(publishButton())
    expect((await screen.findByRole('alert')).textContent).toBe('這項操作限主管執行，您的帳號沒有權限。如需發布或下架，請送審後由主管處理。')
  })

  it('每次開啟都重新檢查（關閉後再開會再查一次）', async () => {
    const loadPublishCheck = vi.fn(() => Promise.resolve({ ok: true, unchanged: false, issues: [] }))
    function Harness() {
      const [open, setOpen] = useState(true)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            開啟發布
          </button>
          <PublishDialog
            open={open}
            draftVersion={3}
            everPublished
            fieldLabels={LABELS}
            loadPublishCheck={loadPublishCheck}
            onPublish={() => Promise.resolve()}
            onClose={() => setOpen(false)}
          />
        </>
      )
    }
    const { user } = renderWithProviders(<Harness />)
    await screen.findByText(/檢查通過/)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: '開啟發布' }))
    await screen.findByText(/檢查通過/)
    expect(loadPublishCheck).toHaveBeenCalledTimes(2)
  })
})
