import type { Locator, Page } from '@playwright/test'
import { nameContaining } from '../support/admin-ui.ts'
import {
  createPublicAppointment,
  createSlot,
  dateOptionName,
  enableOnlineBooking,
  expectBookingStep,
  findAppointmentByReference,
  openAppointmentFromList,
  randomMobile,
  readReceiptReference,
  slotOptionName,
} from '../support/booking.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * U02：只用鍵盤完成主要操作，焦點與對話框行為合理。
 *   - 官網四步驟預約：Tab 進入欄位、方向鍵選 radio、Enter 送出。
 *   - 後台確認對話框：Enter 開啟、焦點進入對話框、Esc 關閉並回到觸發按鈕、鍵盤確認。
 *   - 後台外框：桌面的「跳至主要內容」、手機的選單按鈕與 Esc 關閉。
 */

const MAX_TABS = 80

async function isFocused(target: Locator): Promise<boolean> {
  return target.evaluate((element) => element === document.activeElement)
}

/** 連續按 Tab 直到目標取得焦點 */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let count = 0; count < MAX_TABS; count++) {
    if (await isFocused(target)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`按 ${MAX_TABS} 次 Tab 仍無法聚焦目標元素`)
}

/** Tab 進入 radio 群組後，以空白鍵與方向鍵選到目標 */
async function selectRadioByKeyboard(page: Page, group: Locator, target: Locator): Promise<void> {
  await tabTo(page, group.locator('input[type="radio"]:not([disabled])').first())
  await page.keyboard.press('Space')
  const total = await group.getByRole('radio').count()
  for (let count = 0; count < total && !(await target.isChecked()); count++) {
    await page.keyboard.press('ArrowDown')
  }
  await expect(target).toBeChecked()
}

async function pressNext(page: Page): Promise<void> {
  await tabTo(page, page.getByRole('button', { name: '下一步' }))
  await page.keyboard.press('Enter')
}

test.describe('鍵盤操作', () => {
  test('官網預約：只用鍵盤完成四個步驟並送出', async ({ page, db, request, unique }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 1 })
    const name = unique.name('鍵盤信眾')
    const phone = randomMobile()

    await page.goto('/appointment')
    await expectBookingStep(page, 1)
    await selectRadioByKeyboard(page, page.getByRole('group', { name: '選擇服務項目' }), page.getByRole('radio', { name: nameContaining(service.name) }))
    await pressNext(page)

    await expectBookingStep(page, 2)
    await selectRadioByKeyboard(page, page.getByRole('group', { name: '預約日期' }), page.getByRole('radio', { name: dateOptionName(slot) }))
    await selectRadioByKeyboard(page, page.getByRole('group', { name: '預約時段' }), page.getByRole('radio', { name: slotOptionName(slot) }))
    await pressNext(page)

    await expectBookingStep(page, 3)
    await tabTo(page, page.getByLabel('姓名'))
    await page.keyboard.type(name)
    await tabTo(page, page.getByLabel('聯絡電話'))
    await page.keyboard.type(phone)
    await pressNext(page)

    await expectBookingStep(page, 4)
    await tabTo(page, page.getByRole('button', { name: '送出申請' }))
    await page.keyboard.press('Enter')
    const reference = await readReceiptReference(page)
    expect((await findAppointmentByReference(db, reference))?.slotId).toBe(slot.id)
  })

  test('後台確認對話框：Enter 開啟、焦點在對話框內、Esc 關閉回到按鈕、鍵盤確認', async ({ page, db, request, unique, loginAs }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 1 })
    const reference = await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: slot.id,
      applicant: { name: unique.name('鍵盤確認對象'), phone: randomMobile() },
    })
    await loginAs('ADMIN')
    await openAppointmentFromList(page, reference)

    const trigger = page.getByRole('complementary', { name: '預約操作' }).getByRole('button', { name: '確認預約' })
    await trigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true)

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await tabTo(page, dialog.getByRole('button', { name: '確認預約' }))
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()
    await expect.poll(async () => (await findAppointmentByReference(db, reference))?.status).toBe('CONFIRMED')
  })

  test('後台外框：桌面可跳至主要內容；手機選單可用鍵盤開關且焦點回到選單按鈕', async ({ page, loginAs, browserName, isMobile }) => {
    // Safari（WebKit）預設按 Tab 只停在表單欄位與按鈕、不停在連結（Mac 要按 Option+Tab 或在設定開啟「按 Tab 鍵反白顯示網頁上的每個項目」）。
    // Playwright 的 WebKit 沒有對應的按鍵或設定可以切換，桌面的「Tab 到跳至主要內容連結」無法在 WebKit 驗證；手機的選單按鈕照常檢查。
    test.skip(browserName === 'webkit' && !isMobile, 'WebKit 預設 Tab 不會停在連結（Safari 的預設行為），無法用 Tab 驗證「跳至主要內容」連結')
    await loginAs('ADMIN')
    await page.goto('/admin/appointments')
    await expect(page.getByRole('heading', { name: '預約管理' })).toBeVisible()

    const menuButton = page.getByRole('button', { name: '開啟後台選單' })
    if (await menuButton.isVisible()) {
      await tabTo(page, menuButton)
      await page.keyboard.press('Enter')
      const nav = page.getByRole('navigation', { name: '後台選單' })
      await expect(nav).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(nav).toBeHidden()
      await expect(page.getByRole('button', { name: '開啟後台選單' })).toBeFocused()
    } else {
      await page.keyboard.press('Tab')
      const skip = page.getByRole('link', { name: '跳至主要內容' })
      await expect(skip).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page.locator('#admin-main')).toBeFocused()
    }
  })
})
