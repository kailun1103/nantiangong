// @vitest-environment happy-dom
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetCsrfToken } from '../../../lib/api/client'
import { stubFetch, type FetchStub } from '../../../test-support/fetch'
import { apiErrorResponse, generalAdmin, jsonResponse } from '../../../test-support/fixtures'
import { createTestQueryClient } from '../../../test-support/render'
import LoginPage from './LoginPage'

/*
 * 後台登入頁。這頁由伺服器先畫出表單，手機或慢速網路時 React 還沒接手（hydration）就能輸入與按按鈕：
 * - 伺服器輸出的表單一律 method="post"，送出鈕停用並顯示「載入中…」，接手前送出不會用 GET 把帳密放進網址；
 * - 接手前輸入的內容在接手後保留，接手後按「登入」送出的就是畫面上的值；
 * - 一般操作：必填檢查、帳密錯誤時清空密碼並把焦點移回密碼欄、成功後導向後台。
 */

const EMAIL = 'early@example.test'
const PASSWORD = 'Early-Typed-Password-2026'

let api: FetchStub
let loginResponse: () => Response

beforeEach(() => {
  resetCsrfToken()
  loginResponse = () => jsonResponse({ data: { user: generalAdmin, csrfToken: 'csrf-after-login' } })
  api = stubFetch((request, url) => {
    if (url.pathname === '/api/v1/auth/csrf') return jsonResponse({ data: { token: 'csrf-test' } })
    if (url.pathname === '/api/v1/auth/login' && request.method === 'POST') return loginResponse()
    if (url.pathname === '/api/v1/auth/me') return jsonResponse({ data: generalAdmin })
    return apiErrorResponse(404, 'NOT_FOUND', '找不到')
  })
})

let hydratedRoot: Root | undefined

afterEach(() => {
  if (hydratedRoot) act(() => hydratedRoot?.unmount())
  hydratedRoot = undefined
  cleanup()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

/** 登入頁與登入後的目的地；伺服器輸出、hydration 與一般 render 共用同一棵樹 */
function app(entry = '/admin/login') {
  return (
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/admin/login" element={<LoginPage />} />
          <Route path="/admin" element={<p>後台首頁</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

/** 伺服器輸出的 HTML 放進頁面（React 尚未接手） */
function mountServerHtml(entry?: string): HTMLElement {
  const container = document.createElement('div')
  container.innerHTML = renderToString(app(entry))
  document.body.append(container)
  return container
}

async function hydrate(container: HTMLElement, entry?: string): Promise<unknown[]> {
  const recoverableErrors: unknown[] = []
  await act(async () => {
    hydratedRoot = hydrateRoot(container, app(entry), { onRecoverableError: (error) => recoverableErrors.push(error) })
  })
  return recoverableErrors
}

const emailInput = () => screen.getByRole('textbox', { name: /^Email/ }) as HTMLInputElement
const passwordInput = () => document.querySelector<HTMLInputElement>('input[name="password"]')!

async function postedLogin(): Promise<unknown> {
  const [request] = api.find('POST', '/api/v1/auth/login')
  return request ? request.clone().json() : undefined
}

describe('登入頁：React 接手前', () => {
  it('伺服器輸出：表單為 POST，送出鈕停用並顯示「載入中…」；欄位可以先輸入', () => {
    const container = mountServerHtml()
    const form = container.querySelector('form')!
    expect(form.getAttribute('method')).toBe('post')

    const button = within(form).getByRole('button')
    expect(button.textContent).toBe('載入中…')
    expect(button.hasAttribute('disabled')).toBe(true)
    // 按鈕名稱就是停用的原因，螢幕閱讀器讀到的與畫面相同
    expect(within(form).getByRole('button', { name: '載入中…' })).toBe(button)

    expect(emailInput().disabled).toBe(false)
    expect(passwordInput().disabled).toBe(false)
    // 帳密欄位沒有寫入伺服器輸出的值
    expect(emailInput().getAttribute('value')).toBeNull()
    expect(passwordInput().getAttribute('value')).toBeNull()
  })

  it('接手前輸入的 Email 與密碼在接手後保留；按「登入」送出的就是這些值，並導向後台', async () => {
    const container = mountServerHtml()
    // 模擬 React 接手前使用者已輸入（或密碼管理工具已自動填入）
    emailInput().value = EMAIL
    passwordInput().value = PASSWORD

    const recoverableErrors = await hydrate(container)
    expect(recoverableErrors).toEqual([])
    const button = screen.getByRole('button', { name: '登入' })
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(emailInput().value).toBe(EMAIL)
    expect(passwordInput().value).toBe(PASSWORD)

    await userEvent.setup().click(button)
    expect(await screen.findByText('後台首頁')).toBeTruthy()
    expect(await postedLogin()).toEqual({ email: EMAIL, password: PASSWORD })
  })

  it('帶 next 的登入網址：接手後登入成功導向 next', async () => {
    const entry = '/admin/login?next=%2Fadmin'
    const container = mountServerHtml(entry)
    emailInput().value = ` ${EMAIL} `
    passwordInput().value = PASSWORD
    await hydrate(container, entry)

    await userEvent.setup().click(screen.getByRole('button', { name: '登入' }))
    expect(await screen.findByText('後台首頁')).toBeTruthy()
    // Email 前後空白去除後送出
    expect(await postedLogin()).toEqual({ email: EMAIL, password: PASSWORD })
  })
})

describe('登入頁：一般操作', () => {
  it('瀏覽器端換頁進入時，送出鈕一開始就是「登入」（不會閃「載入中…」），表單仍為 POST', () => {
    render(app())
    expect(screen.getByRole('button', { name: '登入' }).hasAttribute('disabled')).toBe(false)
    expect(screen.queryByRole('button', { name: '載入中…' })).toBeNull()
    expect(document.querySelector('form')?.getAttribute('method')).toBe('post')
  })

  it('沒填就送出：兩個欄位都提示，焦點移到第一個錯誤欄位，不呼叫登入 API', async () => {
    const user = userEvent.setup()
    render(app())
    await user.click(screen.getByRole('button', { name: '登入' }))

    expect(await screen.findByText('請輸入電子郵件')).toBeTruthy()
    expect(screen.getByText('請輸入密碼')).toBeTruthy()
    expect(emailInput().getAttribute('aria-invalid')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(emailInput()))
    expect(api.find('POST', '/api/v1/auth/login')).toHaveLength(0)
  })

  it('帳密錯誤：顯示一致的錯誤訊息，清空密碼，Email 保留，可以再按「登入」', async () => {
    loginResponse = () => apiErrorResponse(401, 'INVALID_CREDENTIALS', '電子郵件或密碼不正確')
    const user = userEvent.setup()
    render(app())
    await user.type(emailInput(), EMAIL)
    await user.type(passwordInput(), PASSWORD)
    await user.click(screen.getByRole('button', { name: '登入' }))

    expect((await screen.findByRole('alert')).textContent).toBe('電子郵件或密碼不正確')
    expect(passwordInput().value).toBe('')
    expect(emailInput().value).toBe(EMAIL)
    expect(screen.getByRole('button', { name: '登入' }).hasAttribute('disabled')).toBe(false)
    // 焦點移回密碼欄要靠瀏覽器「停用的按鈕失去焦點」的行為，happy-dom 沒有，改由 E2E（login-hydration.spec.ts）驗證
  })

  it('伺服器回傳欄位錯誤：顯示在對應欄位，密碼清空', async () => {
    loginResponse = () => apiErrorResponse(400, 'VALIDATION_ERROR', '資料有誤', { email: ['電子郵件格式不正確'] })
    const user = userEvent.setup()
    render(app())
    await user.type(emailInput(), 'not-an-email')
    await user.type(passwordInput(), PASSWORD)
    await user.click(screen.getByRole('button', { name: '登入' }))

    expect(await screen.findByText('電子郵件格式不正確')).toBeTruthy()
    expect(emailInput().getAttribute('aria-invalid')).toBe('true')
    expect(passwordInput().value).toBe('')
    await waitFor(() => expect(document.activeElement).toBe(emailInput()))
  })
})
