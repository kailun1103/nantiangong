import type { Page, Request } from '@playwright/test'
import { credentialsOf } from '../support/admins.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * 登入頁、忘記密碼頁在 React 接手（hydration）前的行為。
 *
 * 這兩頁由伺服器先畫出表單；手機或慢速網路（例如經 ngrok）時，JS 還沒載入完成就看得到、也能輸入。
 * 以 page.route 把頁面的 JS 擋住，直到測試放行，確定「React 尚未接手」的狀態，不靠時間碰運氣。
 * 驗證：
 *   - 接手前不論點「登入」或在欄位按 Enter，帳密都不會出現在網址（不會用 GET 送出），也不會離開登入頁；
 *   - 接手前送出鈕停用並顯示「載入中…」（按鈕名稱即原因，螢幕閱讀器也讀得到）；
 *   - 接手前輸入的內容在接手後保留，接手後可以直接送出。
 */

interface ScriptGate {
  /** 放行被擋住的 JS，讓 React 接手 */
  release: () => void
}

/** 擋住頁面所有 JS 請求，直到呼叫 release */
async function holdScripts(page: Page): Promise<ScriptGate> {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\.js(?:\?|$)/, async (route) => {
    await gate
    // 測試結束、頁面已關閉時 continue 會失敗，忽略即可
    await route.continue().catch(() => undefined)
  })
  return { release }
}

/** 表單元素已由 React 接手（React 會在 DOM 節點上掛 __reactFiber$／__reactProps$） */
async function isHydrated(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const form = document.querySelector('form')
    return form !== null && Object.keys(form).some((key) => key.startsWith('__reactFiber$') || key.startsWith('__reactProps$'))
  })
}

/** 記錄主頁框的所有頁面導覽請求（含表單送出），格式「METHOD 網址」 */
function recordNavigations(page: Page): string[] {
  const navigations: string[] = []
  page.on('request', (request: Request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations.push(`${request.method()} ${request.url()}`)
  })
  return navigations
}

/** 表單裡唯一的送出鈕（React 接手前後名稱不同，以位置取得） */
function submitButton(page: Page) {
  return page.locator('form button[type="submit"]')
}

/**
 * 在 React 接手前嘗試送出：點送出鈕（停用時瀏覽器不會送出，所以用 force 照樣點下去）與在欄位按 Enter。
 * 之後等一下，讓「真的送出了」的情況有時間開始導覽。
 */
async function trySubmitBeforeHydration(page: Page, fieldLabel: string | RegExp): Promise<void> {
  await submitButton(page).click({ force: true, noWaitAfter: true })
  await page.getByLabel(fieldLabel).press('Enter', { noWaitAfter: true })
  // 要驗證的是「沒有發生導覽」，只能等一段時間再檢查
  await page.waitForTimeout(1500)
}

const EARLY_PASSWORD = 'Early-Typed-Password-2026'

test.describe('React 接手前的登入表單', () => {
  test('登入頁：接手前按「登入」或 Enter，帳密不會出現在網址、不會離開登入頁；接手後原本輸入的帳密還在，可直接登入', async ({
    page,
    createAdmin,
  }) => {
    const admin = await createAdmin({ role: 'ADMIN' })
    const { email, password } = credentialsOf(admin)
    const gate = await holdScripts(page)
    const navigations = recordNavigations(page)

    await page.goto('/admin/login', { waitUntil: 'commit' })
    await expect(page.getByLabel('Email')).toBeVisible()
    expect(await isHydrated(page), '此時 JS 被擋住，React 應尚未接手').toBe(false)

    await page.getByLabel('Email').fill(email)
    await page.getByLabel(/^密碼/).fill(password)
    await trySubmitBeforeHydration(page, /^密碼/)

    // 沒有任何表單送出造成的導覽（GET 或 POST 都沒有），帳密不會出現在網址
    expect(navigations).toEqual([`GET ${new URL('/admin/login', page.url()).href}`])
    expect(page.url()).not.toContain(encodeURIComponent(email))
    expect(page.url()).not.toContain(password)
    expect(page.url()).not.toMatch(/[?&](?:email|password)=/)
    await expect(page.getByRole('heading', { name: '登入後台' })).toBeVisible()

    gate.release()
    await expect.poll(() => isHydrated(page)).toBe(true)
    const loginButton = page.getByRole('button', { name: '登入', exact: true })
    await expect(loginButton).toBeEnabled()

    // 接手前輸入的內容保留
    await expect(page.getByLabel('Email')).toHaveValue(email)
    await expect(page.getByLabel(/^密碼/)).toHaveValue(password)

    await loginButton.click()
    await expect(page).toHaveURL(/\/admin\/?(?:[?#]|$)/)
    expect(page.url()).not.toContain(password)
  })

  test('登入頁：接手前送出鈕停用，按鈕顯示「載入中…」說明原因；接手後恢復為「登入」', async ({ page }) => {
    const gate = await holdScripts(page)
    await page.goto('/admin/login', { waitUntil: 'commit' })
    await expect(page.getByLabel('Email')).toBeVisible()

    // 按鈕的可存取名稱即可見文字，螢幕閱讀器讀到的原因與畫面相同
    const loading = page.getByRole('button', { name: '載入中…' })
    await expect(loading).toBeVisible()
    await expect(loading).toBeDisabled()
    await expect(page.getByRole('button', { name: '登入', exact: true })).toHaveCount(0)
    // 即使 JS 一直沒有載入成功，送出也不會走 GET（表單一律 POST）
    await expect(page.locator('form')).toHaveAttribute('method', /^post$/i)

    gate.release()
    await expect(page.getByRole('button', { name: '登入', exact: true })).toBeEnabled()
    await expect(page.getByRole('button', { name: '載入中…' })).toHaveCount(0)
  })

  test('登入頁：接手前只輸入 Email（密碼管理工具自動填入的情況類似），接手後再輸入密碼，Email 不會被清掉', async ({
    page,
    createAdmin,
  }) => {
    const admin = await createAdmin({ role: 'ADMIN' })
    const { email, password } = credentialsOf(admin)
    const gate = await holdScripts(page)

    await page.goto('/admin/login', { waitUntil: 'commit' })
    await page.getByLabel('Email').fill(email)
    expect(await isHydrated(page)).toBe(false)

    gate.release()
    await expect.poll(() => isHydrated(page)).toBe(true)
    await expect(page.getByRole('button', { name: '登入', exact: true })).toBeEnabled()
    await page.getByLabel(/^密碼/).fill(password)
    await expect(page.getByLabel('Email')).toHaveValue(email)

    await page.getByRole('button', { name: '登入', exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/?(?:[?#]|$)/)
  })

  test('忘記密碼頁：接手前送出，Email 不會出現在網址；接手後 Email 保留，可直接寄送', async ({ page, unique }) => {
    const email = unique.email('early-forgot')
    const gate = await holdScripts(page)
    const navigations = recordNavigations(page)

    await page.goto('/admin/forgot-password', { waitUntil: 'commit' })
    await expect(page.getByLabel('Email')).toBeVisible()
    expect(await isHydrated(page)).toBe(false)

    await page.getByLabel('Email').fill(email)
    await trySubmitBeforeHydration(page, 'Email')

    expect(navigations).toEqual([`GET ${new URL('/admin/forgot-password', page.url()).href}`])
    expect(page.url()).not.toContain(encodeURIComponent(email))
    expect(page.url()).not.toMatch(/[?&]email=/)
    await expect(page.getByRole('heading', { name: '忘記密碼' })).toBeVisible()
    await expect(page.getByRole('button', { name: '載入中…' })).toBeDisabled()

    gate.release()
    await expect.poll(() => isHydrated(page)).toBe(true)
    const sendButton = page.getByRole('button', { name: '寄送重設連結' })
    await expect(sendButton).toBeEnabled()
    await expect(page.getByLabel('Email')).toHaveValue(email)

    await sendButton.click()
    await expect(page.getByRole('status').filter({ hasText: /\S/ }).first()).toBeVisible()
    await expect(page.getByText('請輸入電子郵件')).toHaveCount(0)
  })

  test('密碼不會出現在網址：接手前輸入的密碼在接手後送出失敗時清空，網址仍不含帳密', async ({ page, unique }) => {
    const email = unique.email('wrong-password')
    const gate = await holdScripts(page)

    await page.goto('/admin/login', { waitUntil: 'commit' })
    await page.getByLabel('Email').fill(email)
    await page.getByLabel(/^密碼/).fill(EARLY_PASSWORD)

    gate.release()
    await expect(page.getByRole('button', { name: '登入', exact: true })).toBeEnabled()
    await page.getByRole('button', { name: '登入', exact: true }).click()

    await expect(page.getByRole('alert').filter({ hasText: '電子郵件或密碼不正確' })).toBeVisible()
    // 帳密錯誤：密碼清空、焦點回到密碼欄，Email 保留方便重試
    await expect(page.getByLabel(/^密碼/)).toHaveValue('')
    await expect(page.getByLabel(/^密碼/)).toBeFocused()
    await expect(page.getByLabel('Email')).toHaveValue(email)
    expect(page.url()).not.toContain(EARLY_PASSWORD)
    expect(page.url()).not.toMatch(/[?&](?:email|password)=/)
  })
})
