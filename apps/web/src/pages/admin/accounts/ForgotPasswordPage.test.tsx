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
import { apiErrorResponse, jsonResponse } from '../../../test-support/fixtures'
import { createTestQueryClient } from '../../../test-support/render'
import ForgotPasswordPage from './ForgotPasswordPage'

/*
 * 忘記密碼頁。和登入頁一樣由伺服器先畫出表單：
 * - 伺服器輸出的表單為 POST，送出鈕停用並顯示「載入中…」，接手前送出不會把 Email 放進網址；
 * - 接手前輸入的 Email 在接手後保留，可以直接寄送；
 * - 一般操作：格式檢查、修改後錯誤消失、伺服器的中性回覆。
 */

const EMAIL = 'early@example.test'
const NEUTRAL = '若此電子郵件已註冊，我們已寄出重設密碼的連結。'

let api: FetchStub
let forgotResponse: () => Response

beforeEach(() => {
  resetCsrfToken()
  forgotResponse = () => jsonResponse({ data: { message: NEUTRAL } }, 202)
  api = stubFetch((request, url) => {
    if (url.pathname === '/api/v1/auth/csrf') return jsonResponse({ data: { token: 'csrf-test' } })
    if (url.pathname === '/api/v1/auth/forgot-password' && request.method === 'POST') return forgotResponse()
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

function app() {
  return (
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={['/admin/forgot-password']}>
        <Routes>
          <Route path="/admin/forgot-password" element={<ForgotPasswordPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

const emailInput = () => screen.getByRole('textbox', { name: /^Email/ }) as HTMLInputElement

async function postedEmails(): Promise<unknown[]> {
  return Promise.all(api.find('POST', '/api/v1/auth/forgot-password').map((r) => r.clone().json()))
}

describe('忘記密碼頁：React 接手前', () => {
  it('伺服器輸出：表單為 POST，送出鈕停用並顯示「載入中…」；Email 欄可以先輸入', () => {
    const container = document.createElement('div')
    container.innerHTML = renderToString(app())
    document.body.append(container)

    const form = container.querySelector('form')!
    expect(form.getAttribute('method')).toBe('post')
    const button = within(form).getByRole('button', { name: '載入中…' })
    expect(button.hasAttribute('disabled')).toBe(true)
    expect(emailInput().disabled).toBe(false)
  })

  it('接手前輸入的 Email 在接手後保留，按「寄送重設連結」送出的就是這個 Email', async () => {
    const container = document.createElement('div')
    container.innerHTML = renderToString(app())
    document.body.append(container)
    emailInput().value = EMAIL

    const recoverableErrors: unknown[] = []
    await act(async () => {
      hydratedRoot = hydrateRoot(container, app(), { onRecoverableError: (error) => recoverableErrors.push(error) })
    })
    expect(recoverableErrors).toEqual([])
    const button = screen.getByRole('button', { name: '寄送重設連結' })
    expect(button.hasAttribute('disabled')).toBe(false)
    expect(emailInput().value).toBe(EMAIL)

    await userEvent.setup().click(button)
    expect((await screen.findByRole('status')).textContent).toBe(NEUTRAL)
    expect(await postedEmails()).toEqual([{ email: EMAIL }])
  })
})

describe('忘記密碼頁：一般操作', () => {
  it('瀏覽器端換頁進入時，送出鈕一開始就可以按，表單仍為 POST', () => {
    render(app())
    expect(screen.getByRole('button', { name: '寄送重設連結' }).hasAttribute('disabled')).toBe(false)
    expect(document.querySelector('form')?.getAttribute('method')).toBe('post')
  })

  it('格式錯誤：提示並聚焦 Email 欄，不呼叫 API；修改後錯誤消失', async () => {
    const user = userEvent.setup()
    render(app())
    await user.click(screen.getByRole('button', { name: '寄送重設連結' }))
    expect(await screen.findByText('請輸入電子郵件')).toBeTruthy()

    await user.type(emailInput(), 'not-an-email')
    expect(screen.queryByText('請輸入電子郵件')).toBeNull()
    await user.click(screen.getByRole('button', { name: '寄送重設連結' }))
    expect(await screen.findByText('電子郵件格式不正確')).toBeTruthy()
    expect(emailInput().getAttribute('aria-invalid')).toBe('true')
    await waitFor(() => expect(document.activeElement).toBe(emailInput()))
    expect(api.find('POST', '/api/v1/auth/forgot-password')).toHaveLength(0)
  })

  it('送出後顯示伺服器的中性回覆，按鈕改為「重新寄送重設連結」；Email 前後空白去除後送出', async () => {
    const user = userEvent.setup()
    render(app())
    await user.type(emailInput(), `  ${EMAIL} `)
    await user.click(screen.getByRole('button', { name: '寄送重設連結' }))

    expect((await screen.findByRole('status')).textContent).toBe(NEUTRAL)
    expect(screen.getByRole('button', { name: '重新寄送重設連結' })).toBeTruthy()
    expect(await postedEmails()).toEqual([{ email: EMAIL }])
  })

  it('伺服器回傳 Email 欄位錯誤：顯示在欄位旁', async () => {
    forgotResponse = () => apiErrorResponse(400, 'VALIDATION_ERROR', '資料有誤', { email: ['這個電子郵件無法使用'] })
    const user = userEvent.setup()
    render(app())
    await user.type(emailInput(), EMAIL)
    await user.click(screen.getByRole('button', { name: '寄送重設連結' }))

    expect(await screen.findByText('這個電子郵件無法使用')).toBeTruthy()
    await waitFor(() => expect(document.activeElement).toBe(emailInput()))
  })
})
