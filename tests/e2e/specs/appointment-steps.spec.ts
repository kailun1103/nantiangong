import type { Page, Request } from '@playwright/test'
import { nameContaining } from '../support/admin-ui.ts'
import {
  bookingForm,
  chooseRadio,
  clickNext,
  createSlot,
  dateOptionName,
  enableOnlineBooking,
  expectBookingStep,
  fillApplicant,
  randomMobile,
  slotOptionName,
} from '../support/booking.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * 線上預約的步驟（官網 /appointment）：
 *   - React 接手（hydration）前：第一步由伺服器先畫出，接手前點選的服務要保留，「下一步」接手前停用，
 *     不會以瀏覽器預設方式送出而重新載入頁面（網址帶 ?service=<內部 id>，還會誤顯示「服務未開放」）。
 *   - 螢幕閱讀器：步驟列在手機與桌面都讀得到「第 n 步，共 4 步：步驟名稱」；換步驟時焦點移到該步驟的標題，
 *     送出完成時移到「待宮方確認」標題。
 *   - 捲動位置：換步驟後表單停在離畫面頂端約 7rem，步驟列與標題都不被官網頁首蓋住
 *     （html 的 scroll-padding-top 已含頁首高度，表單只補差額，兩者不可疊加）。
 * 手機版即 mobile-chromium（390px）project，步驟名稱在手機只在視覺上隱藏。
 */

/** 擋住頁面所有 JS 請求，直到呼叫 release（確定 React 尚未接手，不靠時間碰運氣） */
async function holdScripts(page: Page): Promise<{ release: () => void }> {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\.js(?:\?|$)/, async (route) => {
    await gate
    await route.continue().catch(() => undefined)
  })
  return { release }
}

/** 預約表單已由 React 接手（React 會在 DOM 節點上掛 __reactFiber$／__reactProps$） */
async function isHydrated(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const form = document.querySelector('form')
    return form !== null && Object.keys(form).some((key) => key.startsWith('__reactFiber$') || key.startsWith('__reactProps$'))
  })
}

function recordNavigations(page: Page): string[] {
  const navigations: string[] = []
  page.on('request', (request: Request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations.push(`${request.method()} ${request.url()}`)
  })
  return navigations
}

/** 步驟列的無障礙樹：每一步讀到的文字（數字是 aria-hidden，不讀） */
function stepperSnapshot(current: number): string {
  const names = ['選擇服務', '日期時段', '聯絡資料', '確認資料']
  const items = names.map((name, i) => {
    const suffix = i < current ? '\\s*（已完成）' : i === current ? '\\s*（目前步驟）' : ''
    return `  - listitem: /第 ${i + 1} 步，共 4 步：\\s*${name}${suffix}/`
  })
  return ['- list "預約步驟":', ...items].join('\n')
}

test.describe('線上預約：React 接手前的第一步', () => {
  test('接手前點選的服務在接手後保留；「下一步」接手前停用並顯示「載入中…」，按了也不會重新載入頁面', async ({ page, db, request }) => {
    const service = await enableOnlineBooking(db, request)
    await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })
    const gate = await holdScripts(page)
    const navigations = recordNavigations(page)

    await page.goto('/appointment', { waitUntil: 'commit' })
    const radio = page.getByRole('radio', { name: nameContaining(service.name) })
    await expect(radio).toBeAttached()
    expect(await isHydrated(page), '此時 JS 被擋住，React 應尚未接手').toBe(false)

    await page.locator('label').filter({ has: radio }).click()
    await expect(radio).toBeChecked()
    // 停用的按鈕瀏覽器不會送出，用 force 照樣點下去；再等一下讓「真的送出了」的情況有時間開始導覽
    await bookingForm(page).locator('button[type="submit"]').click({ force: true, noWaitAfter: true })
    await page.waitForTimeout(1500)
    expect(navigations).toEqual([`GET ${new URL('/appointment', page.url()).href}`])
    expect(page.url()).not.toContain('service=')
    await expect(bookingForm(page).getByRole('button', { name: '載入中…' })).toBeDisabled()

    gate.release()
    await expect.poll(() => isHydrated(page)).toBe(true)
    await expect(bookingForm(page).getByRole('button', { name: '下一步' })).toBeEnabled()
    await expect(radio).toBeChecked()
    await expect(page.getByText(`已選：${service.name}`)).toBeVisible()
    await expect(page.getByText('您剛才瀏覽的服務目前未開放線上預約')).toHaveCount(0)

    await clickNext(page)
    await expectBookingStep(page, 2)
  })
})

test.describe('線上預約：螢幕閱讀器', () => {
  test('步驟列讀得到步驟名稱（手機也是）；換步驟與送出完成時，焦點移到該步驟的標題', async ({ page, db, request, unique }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })
    const stepper = page.getByRole('list', { name: '預約步驟' })
    const heading = (name: string) => page.getByRole('heading', { name, level: 2 })

    await page.goto('/appointment')
    await expectBookingStep(page, 1)
    await expect(stepper).toMatchAriaSnapshot(stepperSnapshot(0))

    await chooseRadio(page, nameContaining(service.name))
    await clickNext(page)
    await expectBookingStep(page, 2)
    await expect(heading('選擇日期與時段')).toBeFocused()
    await expect(stepper).toMatchAriaSnapshot(stepperSnapshot(1))

    await chooseRadio(page, dateOptionName(slot))
    await chooseRadio(page, slotOptionName(slot))
    await clickNext(page)
    await expectBookingStep(page, 3)
    await expect(heading('聯絡資料')).toBeFocused()

    await page.getByRole('button', { name: '上一步' }).click()
    await expectBookingStep(page, 2)
    await expect(heading('選擇日期與時段')).toBeFocused()
    await clickNext(page)
    await expectBookingStep(page, 3)

    await fillApplicant(page, { name: unique.name('報讀信眾'), phone: randomMobile() })
    await clickNext(page)
    await expectBookingStep(page, 4)
    await expect(heading('確認資料')).toBeFocused()
    await expect(stepper).toMatchAriaSnapshot(stepperSnapshot(3))

    await page.getByRole('button', { name: '送出申請' }).click()
    await expect(heading('待宮方確認')).toBeFocused()
  })
})

/** 等捲動停下來（html 在未要求減少動態時是平滑捲動） */
async function waitForScrollEnd(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const before = await page.evaluate(() => window.scrollY)
      await page.waitForTimeout(150)
      return (await page.evaluate(() => window.scrollY)) === before
    })
    .toBe(true)
}

/** 預約表單外框、目前聚焦的標題與官網頁首的位置（離畫面頂端的 px） */
async function positions(page: Page): Promise<{ panelTop: number; headingTop: number; headerBottom: number }> {
  return page.evaluate(() => {
    const panel = document.querySelector('section[aria-label="線上預約"] > div[tabindex="-1"]')
    const header = document.querySelector('.site-header')
    const active = document.activeElement
    if (!panel || !header || !active) throw new Error('找不到預約表單、頁首或焦點元素')
    return {
      panelTop: panel.getBoundingClientRect().top,
      headingTop: active.getBoundingClientRect().top,
      headerBottom: header.getBoundingClientRect().bottom,
    }
  })
}

test.describe('線上預約：換步驟後的捲動位置', () => {
  test('從頁面底部按下一步／上一步：表單停在離畫面頂端約 7rem（112px），步驟列與標題都在頁首下方', async ({ page, db, request, unique }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })
    const scrollToBottom = () => page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))

    async function expectParkedBelowHeader(headingName: string): Promise<void> {
      await expect(page.getByRole('heading', { name: headingName, level: 2 })).toBeFocused()
      await waitForScrollEnd(page)
      const { panelTop, headingTop, headerBottom } = await positions(page)
      expect(Math.abs(panelTop - 112), `表單停點 ${panelTop}px`).toBeLessThanOrEqual(2)
      expect(panelTop).toBeGreaterThanOrEqual(headerBottom)
      expect(headingTop).toBeGreaterThan(headerBottom)
    }

    await page.goto('/appointment')
    await expectBookingStep(page, 1)
    await chooseRadio(page, nameContaining(service.name))
    await scrollToBottom()
    await clickNext(page)
    await expectBookingStep(page, 2)
    await expectParkedBelowHeader('選擇日期與時段')

    await chooseRadio(page, dateOptionName(slot))
    await chooseRadio(page, slotOptionName(slot))
    await scrollToBottom()
    await clickNext(page)
    await expectBookingStep(page, 3)
    await expectParkedBelowHeader('聯絡資料')

    await fillApplicant(page, { name: unique.name('捲動信眾'), phone: randomMobile() })
    await scrollToBottom()
    await clickNext(page)
    await expectBookingStep(page, 4)
    await expectParkedBelowHeader('確認資料')

    await scrollToBottom()
    await page.getByRole('button', { name: '上一步' }).click()
    await expectBookingStep(page, 3)
    await expectParkedBelowHeader('聯絡資料')
  })
})
