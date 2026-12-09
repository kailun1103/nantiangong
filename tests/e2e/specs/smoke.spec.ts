import { expect, test } from '../support/fixtures.ts'

/*
 * 正式 build（npm run build 後以 start 啟動）的基本健康檢查。
 * 對應驗收：U04（直接開網址、正式模式）的一部分，以及 §15「建置：公開 SSR HTML」。
 */

test.describe('smoke：正式 build', () => {
  test('首頁 SSR HTML 含宮名與 title', async ({ request }) => {
    const response = await request.get('/')
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('text/html')

    const html = await response.text()
    const title = /<title[^>]*>([^<]*)<\/title>/.exec(html)?.[1] ?? ''
    expect(title).toContain('南天宮')
    // 宮名要出現在伺服器輸出的 body，而不是等瀏覽器執行 JS 後才出現
    const body = html.slice(html.search(/<body[\s>]/))
    expect(body).toContain('南天宮')
  })

  test('未登入開 /admin 會導向 /admin/login', async ({ page }) => {
    await page.goto('/admin')
    await expect(page).toHaveURL(/\/admin\/login(?:[?#]|$)/)
  })

  test('未知網址回 404', async ({ page, unique }) => {
    const response = await page.goto(`/${unique.slug('not-found')}`)
    expect(response?.status()).toBe(404)
  })

  // 其他 spec 依賴的 fixture（DB 建帳號 → 經 web 代理以 API 登入 → Cookie 進 context）自我檢查
  test('loginAs 建立的主管經代理登入後，Session 生效', async ({ context, loginAs }) => {
    const admin = await loginAs('SUPERVISOR')
    const response = await context.request.get('/api/v1/auth/me')
    expect(response.status()).toBe(200)
    expect(await response.json()).toMatchObject({ data: { email: admin.email, role: 'SUPERVISOR' } })
  })
})
