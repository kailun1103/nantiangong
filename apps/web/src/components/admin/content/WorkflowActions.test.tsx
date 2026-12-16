// @vitest-environment happy-dom
import { useRef, useState, type RefObject } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '../../../lib/api/errors'
import type { AdminRole } from '../../../lib/auth'
import { ContentApiError } from '../../../hooks/admin/content/errors'
import { deferred } from '../../../test-support/fixtures'
import { emulateBrowserFocus } from '../../../test-support/layout'
import { renderWithProviders } from '../../../test-support/render'
import type { EntryStatus } from './model/status'
import WorkflowActions, { type PublishCheck, type WithdrawImpact } from './WorkflowActions'

// 補上瀏覽器的焦點規則（見 test-support/layout.ts），才能驗證對話框關閉後焦點回到哪裡
beforeEach(emulateBrowserFocus)
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const DRAFT: EntryStatus = { published: false, everPublished: false, archived: false, hasUnpublishedChanges: true, review: 'none' }
const PUBLISHED: EntryStatus = { ...DRAFT, published: true, everPublished: true, hasUnpublishedChanges: false }
const ARCHIVED: EntryStatus = { ...DRAFT, archived: true }

const NO_IMPACT: WithdrawImpact = { futureActiveAppointments: null, references: [] }

interface Options {
  role?: AdminRole
  singleton?: boolean
  status?: EntryStatus
  blockedReason?: string | null
  loadImpact?: () => Promise<WithdrawImpact>
  loadPublishCheck?: () => Promise<PublishCheck>
  onPublish?: () => Promise<void>
  onUnpublish?: (reason: string, impact: WithdrawImpact | null) => Promise<void>
  onArchive?: (reason: string, impact: WithdrawImpact | null) => Promise<void>
  onUnarchive?: () => Promise<void>
  fallbackFocusRef?: RefObject<HTMLElement | null>
}

function renderActions(options: Options = {}) {
  const props = {
    loadImpact: options.loadImpact ?? vi.fn(() => Promise.resolve(NO_IMPACT)),
    loadPublishCheck: options.loadPublishCheck ?? vi.fn(() => Promise.resolve({ ok: true, unchanged: false, issues: [] })),
    onPublish: options.onPublish ?? vi.fn(() => Promise.resolve()),
    onUnpublish: options.onUnpublish ?? vi.fn(() => Promise.resolve()),
    onArchive: options.onArchive ?? vi.fn(() => Promise.resolve()),
    onUnarchive: options.onUnarchive ?? vi.fn(() => Promise.resolve()),
  }
  const result = renderWithProviders(
    <WorkflowActions
      role={options.role ?? 'SUPERVISOR'}
      singleton={options.singleton ?? false}
      itemLabel="服務"
      status={options.status ?? PUBLISHED}
      draftVersion={7}
      blockedReason={options.blockedReason}
      fieldLabels={{ name: '名稱' }}
      fallbackFocusRef={options.fallbackFocusRef}
      {...props}
    />,
  )
  return { ...result, props }
}

/** 對話框外的操作按鈕名稱（依畫面順序） */
function actionButtons(): string[] {
  return screen
    .queryAllByRole('button')
    .filter((button) => !button.closest('dialog'))
    .map((button) => button.textContent ?? '')
}

describe('WorkflowActions 依角色與狀態顯示的按鈕', () => {
  it('管理員看到已發布內容的發布、下架與封存；沒有送審步驟', () => {
    renderActions({ role: 'SUPERVISOR', status: PUBLISHED })
    expect(actionButtons()).toEqual(['發布', '下架', '封存'])
    expect(screen.getByRole('button', { name: '發布' }).className).toContain('btn-primary')
    expect(screen.queryByRole('button', { name: /送審/ })).toBeNull()
    expect(document.body.textContent).not.toMatch(/送審|待審|主管/)
  })

  it('沒有發布權限的舊帳號（ADMIN）沒有任何操作按鈕，只說明要改用管理員帳號', () => {
    renderActions({ role: 'ADMIN', status: PUBLISHED })
    expect(actionButtons()).toEqual([])
    expect(screen.getByText('這個帳號沒有發布權限，請改用管理員帳號發布。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /送審/ })).toBeNull()
    expect(screen.queryByRole('link', { name: /發布變更/ })).toBeNull()
  })

  it('從未發布的內容沒有「下架」', () => {
    renderActions({ status: DRAFT })
    expect(actionButtons()).toEqual(['發布', '封存'])
  })

  it('已封存：管理員只看到「解除封存」，舊帳號沒有任何操作', () => {
    renderActions({ status: ARCHIVED })
    expect(actionButtons()).toEqual(['解除封存'])
    cleanup()
    renderActions({ role: 'ADMIN', status: ARCHIVED })
    expect(screen.queryAllByRole('button').filter((button) => !button.closest('dialog'))).toHaveLength(0)
  })

  it('網站固定資料（單筆內容）不能下架或封存，並說明以發布新版本更新', () => {
    renderActions({ singleton: true, status: PUBLISHED })
    expect(actionButtons()).toEqual(['發布'])
    expect(screen.getByText('這是網站固定資料，不能下架或封存；以發布新版本更新官網。')).toBeTruthy()
  })

  it('後端仍帶著舊的送審標記時照常顯示「發布」，不出現送審相關字樣', () => {
    renderActions({ status: { ...DRAFT, review: 'pending', reviewRequestedVersion: 6 } })
    expect(actionButtons()).toEqual(['發布', '封存'])
    expect(screen.getByRole('button', { name: '發布' }).hasAttribute('disabled')).toBe(false)
    expect(document.body.textContent).not.toMatch(/送審|待審/)
  })

  it('提示可以到「發布變更」一次發布多項修改；已封存時不顯示', () => {
    renderActions({ status: PUBLISHED })
    expect(screen.getByRole('link', { name: '「發布變更」' }).getAttribute('href')).toBe('/admin/publish')
    cleanup()
    renderActions({ status: ARCHIVED })
    expect(screen.queryByRole('link', { name: /發布變更/ })).toBeNull()
  })

  it('有阻擋原因（例如版本衝突）時所有操作停用並顯示原因', () => {
    renderActions({ blockedReason: '請先處理版本衝突。' })
    const buttons = screen.getAllByRole('button').filter((button) => !button.closest('dialog'))
    expect(buttons.map((button) => button.textContent)).toEqual(['發布', '下架', '封存'])
    expect(buttons.every((button) => button.hasAttribute('disabled'))).toBe(true)
    expect(screen.getByText('請先處理版本衝突。')).toBeTruthy()
  })
})

describe('WorkflowActions 操作後的焦點', () => {
  it('解除封存後「解除封存」按鈕消失：焦點移到區塊標題，不掉到 body', async () => {
    const gate = deferred<void>()
    function Harness() {
      const [status, setStatus] = useState<EntryStatus>(ARCHIVED)
      const headingRef = useRef<HTMLHeadingElement>(null)
      return (
        <section>
          <h2 ref={headingRef} tabIndex={-1}>
            發布
          </h2>
          <WorkflowActions
            role="SUPERVISOR"
            singleton={false}
            itemLabel="服務"
            status={status}
            draftVersion={7}
            fieldLabels={{}}
            fallbackFocusRef={headingRef}
            loadPublishCheck={() => Promise.resolve({ ok: true, unchanged: false, issues: [] })}
            loadImpact={() => Promise.resolve(NO_IMPACT)}
            onPublish={() => Promise.resolve()}
            onUnpublish={() => Promise.resolve()}
            onArchive={() => Promise.resolve()}
            onUnarchive={async () => {
              await gate.promise
              setStatus(DRAFT)
            }}
          />
        </section>
      )
    }
    const { user } = renderWithProviders(<Harness />)
    await user.click(screen.getByRole('button', { name: '解除封存' }))
    const dialog = screen.getByRole('dialog', { name: '解除封存？' })
    expect(dialog.textContent).toContain('解除封存後回到草稿狀態，不會直接公開；需要時再發布。')
    await user.click(within(dialog).getByRole('button', { name: '解除封存' }))
    gate.resolve()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('button', { name: '解除封存' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '發布' }))
  })
})

describe('WorkflowActions 下架與封存', () => {
  it('下架：先顯示影響範圍（未來有效預約數），必須填寫原因才送出', async () => {
    const impact = deferred<WithdrawImpact>()
    const onUnpublish = vi.fn(() => Promise.resolve())
    const { user } = renderActions({ loadImpact: () => impact.promise, onUnpublish })
    await user.click(screen.getByRole('button', { name: '下架' }))
    const dialog = screen.getByRole('dialog', { name: '下架這個服務？' })
    expect(within(dialog).getByRole('status').textContent).toContain('正在確認影響範圍…')

    impact.resolve({ futureActiveAppointments: 3, references: [] })
    expect(await within(dialog).findByText(/這個服務目前有 3 筆未來的有效預約/)).toBeTruthy()

    const reason = within(dialog).getByRole('textbox', { name: /下架用途與原因/ })
    // 有原因欄位時，開啟後焦點在原因欄位
    expect(document.activeElement).toBe(reason)
    await user.click(within(dialog).getByRole('button', { name: '下架' }))
    expect(within(dialog).getByText('請填寫下架用途與原因')).toBeTruthy()
    expect(reason.getAttribute('aria-invalid')).toBe('true')
    expect(onUnpublish).not.toHaveBeenCalled()

    await user.type(reason, '  年度服務調整  ')
    await user.click(within(dialog).getByRole('button', { name: '下架' }))
    expect(onUnpublish).toHaveBeenCalledWith('年度服務調整', { futureActiveAppointments: 3, references: [] })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('仍有公開內容引用時列出來源並擋下，不送出下架', async () => {
    const onUnpublish = vi.fn(() => Promise.resolve())
    const { user } = renderActions({
      loadImpact: () =>
        Promise.resolve({
          futureActiveAppointments: 0,
          references: [
            { label: '宮廟主祀', title: '南天宮簡介', href: '/admin/content/temple' },
            // 後端的 label 已含來源名稱時不重複附加
            { label: '首頁精選服務（首頁）', title: '首頁' },
          ],
        }),
      onUnpublish,
    })
    await user.click(screen.getByRole('button', { name: '下架' }))
    const dialog = screen.getByRole('dialog', { name: '下架這個服務？' })
    const link = await within(dialog).findByRole('link', { name: '宮廟主祀（南天宮簡介）' })
    expect(link.getAttribute('href')).toBe('/admin/content/temple')
    // 沒有連結的來源以純文字列出
    expect(within(dialog).getByText('首頁精選服務（首頁）').tagName).toBe('LI')

    await user.type(within(dialog).getByRole('textbox', { name: /下架用途與原因/ }), '停辦')
    await user.click(within(dialog).getByRole('button', { name: '下架' }))
    expect(within(dialog).getByRole('alert').textContent).toBe('仍有公開內容引用這個服務，請先依上方清單改選其他項目並發布。')
    expect(onUnpublish).not.toHaveBeenCalled()
  })

  it('影響範圍還在確認時按下確認：等結果出來再送出，不必重按', async () => {
    const impact = deferred<WithdrawImpact>()
    const onArchive = vi.fn(() => Promise.resolve())
    const { user } = renderActions({ loadImpact: () => impact.promise, onArchive })
    await user.click(screen.getByRole('button', { name: '封存' }))
    const dialog = screen.getByRole('dialog', { name: '封存這個服務？' })
    await user.type(within(dialog).getByRole('textbox', { name: /封存原因/ }), '不再提供')
    await user.click(within(dialog).getByRole('button', { name: '封存' }))
    expect(onArchive).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('button', { name: '處理中…' }).hasAttribute('disabled')).toBe(true)

    impact.resolve({ futureActiveAppointments: 0, references: [] })
    await waitFor(() => expect(onArchive).toHaveBeenCalledWith('不再提供', { futureActiveAppointments: 0, references: [] }))
  })

  it('封存被後端以「仍被引用」拒絕：列出引用來源，對話框保持開啟並保留原因', async () => {
    const error = new ContentApiError(new ApiError({ status: 409, code: 'CONTENT_IN_USE', message: '仍被引用' }), {
      references: [{ entryId: 'e1', kind: 'HOME', title: '首頁', fieldPath: 'featuredServices', label: '首頁精選服務' }],
    })
    const { user } = renderActions({
      loadImpact: () => Promise.resolve({ futureActiveAppointments: 0, references: [] }),
      onArchive: () => Promise.reject(error),
    })
    await user.click(screen.getByRole('button', { name: '封存' }))
    const dialog = screen.getByRole('dialog', { name: '封存這個服務？' })
    await within(dialog).findByText('這個服務目前沒有未來的有效預約。操作後官網停止接受新申請。')
    const reason = within(dialog).getByRole('textbox', { name: /封存原因/ })
    await user.type(reason, '整併服務')
    await user.click(within(dialog).getByRole('button', { name: '封存' }))

    const items = await within(dialog).findAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual([
      '仍被引用：這筆內容仍被官網公開內容引用（例如首頁精選、宮廟主祀）。請先到引用它的頁面改選其他項目並發布，再回來下架或封存。',
      '首頁精選服務：首頁',
    ])
    expect((reason as HTMLTextAreaElement).value).toBe('整併服務')
  })

  it('送出中按 Esc 不會關閉對話框；送出前可用 Esc 關閉', async () => {
    const pending = deferred<void>()
    const { user } = renderActions({ onUnarchive: () => pending.promise, status: ARCHIVED })
    const trigger = screen.getByRole('button', { name: '解除封存' })
    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: '解除封存？' })
    // 瀏覽器按 Esc 時對 <dialog> 發出 cancel 事件（happy-dom 不會自動發出，這裡直接觸發）
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    await user.click(trigger)
    const reopened = screen.getByRole('dialog', { name: '解除封存？' })
    await user.click(within(reopened).getByRole('button', { name: '解除封存' }))
    fireEvent(reopened, new Event('cancel', { cancelable: true }))
    expect(screen.getByRole('dialog', { name: '解除封存？' })).toBeTruthy()
    pending.resolve()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('WorkflowActions 發布', () => {
  it('按「發布」開啟發布對話框並向後端取得發布前檢查', async () => {
    const loadPublishCheck = vi.fn(() => Promise.resolve({ ok: true, unchanged: false, issues: [] }))
    const { user } = renderActions({ loadPublishCheck })
    await user.click(screen.getByRole('button', { name: '發布' }))
    const dialog = screen.getByRole('dialog', { name: '發布到官網' })
    expect(await within(dialog).findByText('檢查通過：必要欄位、圖片、引用與連結都沒有問題。')).toBeTruthy()
    expect(loadPublishCheck).toHaveBeenCalledTimes(1)
  })
})
