import { randomUUID } from 'node:crypto'
import { expect, test } from '../support/fixtures.ts'

/*
 * U03（E2E 部分）：API 失敗、找不到資料、找不到頁面都有看得懂且能恢復的畫面。
 * API 失敗依 verification §5 以 page.route 模擬：只把清單請求改回 503（DEPENDENCY_UNAVAILABLE），
 * 解除後按「重新載入」必須向真實 API 取得資料，畫面恢復正常。
 * 權限不足與登入過期見 accounts.spec.ts。
 */

const APPOINTMENT_LIST_API = /\/api\/v1\/admin\/appointments(?:\?|$)/

test.describe('後台錯誤狀態', () => {
  test('預約清單 API 暫時失敗：顯示錯誤與重新載入，恢復後重新載入可看到清單', async ({ page, loginAs }) => {
    await loginAs('ADMIN')
    await page.route(APPOINTMENT_LIST_API, (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'DEPENDENCY_UNAVAILABLE', message: '資料庫暫時無法使用，請稍後再試。', fieldErrors: {}, requestId: 'e2e-simulated' },
        }),
      }),
    )
    await page.goto('/admin/appointments')
    const failure = page.getByRole('alert').filter({ hasText: '資料載入失敗' })
    // 5xx 會自動重試數次才顯示錯誤
    await expect(failure).toBeVisible({ timeout: 30_000 })
    await expect(failure).toContainText('資料庫暫時無法使用')

    await page.unroute(APPOINTMENT_LIST_API)
    await failure.getByRole('button', { name: '重新載入' }).click()
    await expect(failure).toBeHidden()
    // 桌面為表格、手機為卡片；兩者都有分頁的「共 N 筆」或空資料提示
    await expect(page.getByText(/^共 \d+ 筆/).or(page.getByText('目前沒有預約')).first()).toBeVisible()
  })

  test('不存在的預約與後台網址：顯示找不到並提供返回', async ({ page, loginAs }) => {
    await loginAs('ADMIN')
    await page.goto(`/admin/appointments/${randomUUID()}`)
    // NotFoundState（StatePanel）的標題是段落，返回連結為「回到預約列表」
    const main = page.getByRole('main')
    await expect(main.getByText('找不到這筆預約', { exact: true })).toBeVisible()
    await main.getByRole('link', { name: '回到預約列表' }).last().click()
    await expect(page).toHaveURL(/\/admin\/appointments(?:[?#]|$)/)

    await page.goto('/admin/no-such-page')
    await expect(page.getByRole('main').getByText('找不到這個頁面', { exact: true })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: '回到工作總覽' })).toBeVisible()
  })
})
