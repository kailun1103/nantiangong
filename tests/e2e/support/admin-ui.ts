import { expect, type Locator, type Page } from '@playwright/test'
import { isRecord } from './api.ts'
import type { Credentials } from './auth.ts'

/*
 * 後台共用畫面操作。名稱依 apps/web 的實作與各 UI agent 約定：
 * - 外框（components/layout/AdminLayout.tsx）：手機頂列「開啟後台選單」、nav「後台選單」、按鈕「登出」。
 * - 登入（accounts）：label「Email」「密碼」、按鈕「登入」；reason=expired 時顯示「登入已過期」。
 * - 權限不足（components/admin/ui/ForbiddenState.tsx）：段落「沒有權限查看這個頁面」與連結「回到工作總覽」。
 * - 確認對話框（components/admin/ui/ConfirmDialog.tsx）：<dialog>、原因欄 label「原因」。
 */

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 名稱含指定文字（自動跳脫）的 RegExp，用於帶 sr-only 補充說明的按鈕或連結 */
export function nameContaining(...parts: string[]): RegExp {
  return new RegExp(parts.map(escapeRegExp).join('.*'))
}

/** 以登入表單登入（不經 API），回傳後等待離開登入頁 */
export async function loginThroughForm(page: Page, credentials: Credentials, path = '/admin/login'): Promise<void> {
  await page.goto(path)
  await page.getByLabel('Email').fill(credentials.email)
  await page.getByLabel(/^密碼/).fill(credentials.password)
  await page.getByRole('button', { name: '登入', exact: true }).click()
  await expect(page).not.toHaveURL(/\/admin\/login(?:[?#]|$)/)
}

export async function expectLoginPage(page: Page, options: { expired?: boolean } = {}): Promise<void> {
  await expect(page).toHaveURL(/\/admin\/login(?:[?#]|$)/)
  await expect(page.getByRole('heading', { name: '登入後台' })).toBeVisible()
  if (options.expired) await expect(page.getByText('登入已過期')).toBeVisible()
}

/** StatePanel 的標題是段落（非 heading），以主要內容區的完整文字比對 */
export async function expectForbidden(page: Page): Promise<void> {
  await expect(page.getByRole('main').getByText('沒有權限查看這個頁面', { exact: true })).toBeVisible()
}

/** 手機寬度時先展開後台選單；桌面直接回傳 */
export async function openAdminMenu(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: '開啟後台選單' })
  // 剛換頁時外框可能還沒畫出來：先等選單按鈕（手機）或選單本身（桌面、已展開）出現，再判斷要不要展開
  await expect(toggle.or(page.getByRole('navigation', { name: '後台選單' })).first()).toBeVisible()
  if (await toggle.isVisible()) await toggle.click()
}

/** 後台選單（手機會先展開） */
export async function adminNav(page: Page): Promise<Locator> {
  await openAdminMenu(page)
  const nav = page.getByRole('navigation', { name: '後台選單' })
  await expect(nav).toBeVisible()
  return nav
}

export async function logoutThroughUi(page: Page): Promise<void> {
  await openAdminMenu(page)
  await page.getByRole('button', { name: '登出' }).click()
  await expect(page).toHaveURL(/\/admin\/login(?:[?#]|$)/)
}

/** 目前開啟的對話框（<dialog> 以 showModal 開啟） */
export function openDialog(page: Page, name?: string | RegExp): Locator {
  return name === undefined ? page.getByRole('dialog') : page.getByRole('dialog', { name })
}

/** 在已開啟的對話框填原因（選填）並按下確認鈕，等待對話框關閉 */
export async function confirmDialog(page: Page, confirmLabel: string | RegExp, reason?: string): Promise<void> {
  const dialog = openDialog(page)
  await expect(dialog).toBeVisible()
  if (reason !== undefined) await dialog.getByLabel('原因').fill(reason)
  await dialog.getByRole('button', { name: confirmLabel, exact: typeof confirmLabel === 'string' }).click()
  await expect(dialog).toBeHidden()
}

/**
 * 內容編輯頁等處的儲存狀態（components/admin/ui/SaveStatus.tsx，role=status）。
 * 手機版側欄「儲存與發布」與底部操作列各有一個，取第一個可見者。
 */
export function saveStatus(page: Page, label: '尚未儲存' | '儲存中' | '已儲存' | '儲存失敗'): Locator {
  return page.getByRole('status').filter({ hasText: label, visible: true }).first()
}

/** 點連結：target=_blank 時回傳新分頁（已載入），否則在原頁導航並回傳原頁 */
export async function followLink(page: Page, link: Locator): Promise<Page> {
  if ((await link.getAttribute('target')) === '_blank') {
    const [popup] = await Promise.all([page.context().waitForEvent('page'), link.click()])
    await popup.waitForLoadState()
    return popup
  }
  await link.click()
  return page
}

// ── 內容編輯頁（content-ui） ──────────────────────────────────
// 欄位 label 含「必填／選填」，以「開頭符合」比對，避免「標題」撞到「SEO 標題」。

/** 內容編輯頁的欄位，例：contentField(page, '標題') */
export function contentField(scope: Page | Locator, label: string): Locator {
  return scope.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))
}

/** 等待 autosave 完成（SaveStatus 顯示「已儲存」） */
export async function expectSaved(page: Page): Promise<void> {
  await expect(saveStatus(page, '已儲存')).toBeVisible({ timeout: 20_000 })
}

/** 編輯頁發布（管理員）：對話框先載入發布前檢查，再按對話框內的「發布」 */
export async function publishFromEditor(page: Page): Promise<void> {
  await page.getByRole('button', { name: '發布', exact: true }).first().click()
  await confirmDialog(page, '發布')
}

/** 編輯頁：舊的「一般管理員」（ADMIN）帳號沒有發布等按鈕，只顯示這段說明 */
export const NO_PUBLISH_PERMISSION_TEXT = '這個帳號沒有發布權限，請改用管理員帳號發布。'

/** 管理員下架：原因欄「下架用途與原因」 */
export async function unpublishFromEditor(page: Page, reason: string): Promise<void> {
  await page.getByRole('button', { name: '下架', exact: true }).click()
  const dialog = openDialog(page)
  await expect(dialog).toBeVisible()
  await dialog.getByLabel(/下架用途與原因/).fill(reason)
  await dialog.getByRole('button', { name: '下架', exact: true }).click()
  await expect(dialog).toBeHidden()
}

/** 草稿預覽網址（public-site 與 content-ui 約定：kind 為 API 種類小寫單數，例 event、site-settings） */
export function previewPath(kind: string, id: string): string {
  return `/admin/preview/${kind}/${encodeURIComponent(id)}`
}

// ── 發布變更（/admin/publish；components/admin/content/publish-all/*） ──────
// 頂列連結「發布變更」帶數量（數字 aria-hidden，sr-only「（N 項還沒發布）」）；沒有待發布時改為「全部已發布」。
// 清單每一筆是 <li>：h3 標題（單筆內容用區塊名稱，例「首頁」）、勾選框「發布「標題」」、檢查結果、「去補上」連結。
// 底部固定列：role=status「已勾選 N 項…」與按鈕「發布勾選的 N 項」；完成後顯示 h2「發布結果：成功 N 項・失敗 M 項」。

/**
 * 頂列的「發布變更」連結；給 count 時名稱須含「（count 項還沒發布）」。
 * 以「發布變更」開頭比對，不會撞到編輯頁說明文字裡的「「發布變更」」連結；手機與桌面頂列同時只顯示一個。
 */
export function pendingChangesLink(page: Page, count?: number): Locator {
  return page.getByRole('link', { name: count === undefined ? /^發布變更/ : new RegExp(`^發布變更.*（${count} 項還沒發布）`) })
}

/** 頂列沒有待發布修改時的「全部已發布」連結 */
export function allPublishedLink(page: Page): Locator {
  return page.getByRole('link', { name: '全部已發布', exact: true })
}

/** 發布變更清單中的一筆（標題後面可能接著「已發布」等狀態標籤） */
export function pendingChangeCard(page: Page, title: string): Locator {
  const heading = page.getByRole('heading', { level: 3, name: new RegExp(`^${escapeRegExp(title)}(?![0-9])`) })
  return page.getByRole('main').getByRole('listitem').filter({ has: heading })
}

/** 發布變更清單中某一筆的勾選框 */
export function pendingChangeCheckbox(page: Page, title: string): Locator {
  return page.getByRole('main').getByRole('checkbox', { name: `發布「${title}」`, exact: true })
}

/** 發布變更底部固定列的狀態文字（「已勾選 N 項…」「正在檢查…」「正在發布…」） */
export function publishBarStatus(page: Page): Locator {
  return page.getByRole('main').getByRole('status').filter({ hasText: /已勾選|正在|沒有發布權限/ })
}

/**
 * 「發布變更」與頂列數量只顯示指定的內容：攔截各種內容的待發布列表請求（hasUnpublishedChanges=true），
 * 只留下 ids 內的項目。E2E 平行執行時其他測試的草稿也會列出，不篩選的話數量無法預期，
 * 按下發布還會把其他測試的草稿一起發布。回應本身來自真的 API，只是濾掉其他項目；
 * 內容、發布前檢查與發布請求都不受影響。須在開啟頁面前呼叫。
 */
export async function showOnlyPendingChanges(page: Page, ids: readonly string[]): Promise<void> {
  const allowed = new Set(ids.map((id) => id.toLowerCase()))
  await page.route(
    (url) => /^\/api\/v1\/admin\/content\/[^/]+$/.test(url.pathname) && url.searchParams.get('hasUnpublishedChanges') === 'true',
    async (route) => {
      try {
        const response = await route.fetch()
        if (!response.ok()) {
          await route.fulfill({ response })
          return
        }
        const body: unknown = await response.json()
        if (!isRecord(body) || !Array.isArray(body.data)) throw new Error(`待發布列表的回應格式不符：${JSON.stringify(body).slice(0, 300)}`)
        const items: unknown[] = body.data
        const data = items.filter((item) => isRecord(item) && typeof item.id === 'string' && allowed.has(item.id.toLowerCase()))
        // meta（total 等）保持原樣：前端依 total 決定要不要取下一頁，每一頁都會經過這裡篩選
        await route.fulfill({ response, json: { ...body, data } })
      } catch (error) {
        // 測試結束關閉頁面時仍在進行的請求（例如發布後的重新取得）會失敗：回應已釋放或頁面已關閉，忽略即可
        if (page.isClosed() || /disposed|has been closed/i.test(String(error))) return
        throw error
      }
    },
  )
}
