import { expect, type Locator, type Page } from '@playwright/test'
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

/** 編輯頁：送審（確認對話框的確認鈕也叫「送審」） */
export async function submitForReview(page: Page): Promise<void> {
  await page.getByRole('button', { name: '送審', exact: true }).click()
  await confirmDialog(page, '送審')
  await expect(page.getByRole('button', { name: '已送審' })).toBeDisabled()
}

/** 主管發布：對話框先載入發布前檢查，再按對話框內的「發布」 */
export async function publishFromEditor(page: Page): Promise<void> {
  await page.getByRole('button', { name: '發布', exact: true }).first().click()
  await confirmDialog(page, '發布')
}

/** 主管下架：原因欄「下架用途與原因」 */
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
