import type { Locator, Page } from '@playwright/test'
import {
  adminAppointmentTime,
  adminCalendarDay,
  chooseRadio,
  createConsecutiveSlots,
  createPublicAppointment,
  enableMultiSlotBooking,
  findAppointmentByReference,
  heldSlotIds,
  openAppointmentFromList,
  publicRemaining,
  randomMobile,
} from '../support/booking.ts'
import { createEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * 連續預約多個時段：後台的顯示與處理。
 * 預約以公開 API 建立（POST /api/v1/appointments 帶 slotCount）；民眾畫面的操作在 multi-slot-public.spec.ts。
 * 服務使用 db:seed 的「命盤論事」（enableMultiSlotBooking 打開線上預約與連續預約），
 * 不碰其他 spec 使用的「補運祭改」。每個測試自建不重疊的連續時段，可平行執行。
 * 「可連續預約多個時段」開關的測試另建一個未發布的服務，不影響命盤論事的設定。
 */

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 詳細頁「目前安排」的時間欄（含「連續占用 N 個時段」說明） */
function timeField(page: Page, slotCount: number): Locator {
  return page.locator('dd').filter({ hasText: `連續占用 ${slotCount} 個時段，每個時段各占一個名額` })
}

/** 操作紀錄中某一筆的「時段」欄 */
function timelineSlotRow(page: Page, action: string): Locator {
  return page
    .getByRole('listitem')
    .filter({ hasText: new RegExp(`^${escapeRegExp(action)}`) })
    .locator('dt', { hasText: '時段' })
    .locator('xpath=following-sibling::dd[1]')
}

test.describe('連續預約多個時段：後台', () => {
  test('列表與詳細頁顯示整段時間與總長度；中間時段的詳細頁也列出這筆預約', async ({ page, db, request, unique, loginAs }) => {
    const service = await enableMultiSlotBooking(db, request)
    const slots = await createConsecutiveSlots(db, { serviceIds: [service.serviceId], count: 3 })
    const applicant = { name: unique.name('連續三小時'), phone: randomMobile() }
    const reference = await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: slots[0]!.id,
      slotCount: 3,
      applicant,
    })
    const appointment = await findAppointmentByReference(db, reference)
    expect(appointment).toMatchObject({ status: 'PENDING', slotId: slots[0]!.id, endSlotId: slots[2]!.id })
    expect(await heldSlotIds(db, appointment!.id)).toEqual(slots.map((slot) => slot.id))
    // 三個時段各占一個名額
    for (const slot of slots) expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(0)

    const range = adminAppointmentTime(slots)
    expect(range).toMatch(/（3 小時）$/)
    await loginAs('ADMIN')

    // 列表：預約時間欄顯示整段時間（桌面表格與手機卡片各有一份，取可見者）
    await page.goto('/admin/appointments')
    const search = page.getByRole('search', { name: '篩選預約' })
    await search.getByLabel('搜尋').fill(reference)
    await search.getByRole('button', { name: '搜尋' }).click()
    await expect(page.getByText(range, { exact: true }).filter({ visible: true })).toHaveCount(1)

    // 詳細頁：時間、連續占用說明、申請紀錄的「時段」
    await page.getByRole('link', { name: reference, exact: true }).click()
    await expect(page.getByRole('heading', { name: `預約 ${reference}` })).toBeVisible()
    await expect(timeField(page, 3)).toContainText(range)
    await expect(timelineSlotRow(page, '民眾送出申請')).toHaveText(range)

    // 中間時段：舊的時段詳細頁網址導向時段行事曆並開啟這個時段，預約名單也列出這筆預約（它也占了這個時段的名額）
    const middle = slots[1]!
    await page.goto(`/admin/slots/${middle.id}`)
    await expect(page).toHaveURL(new RegExp(`/admin/slots\\?(?=(?:.*&)?panel=slot(?:&|$))(?=(?:.*&)?slot=${middle.id}(?:&|$))`))
    const panel = page.getByRole('complementary', { name: '時段編輯區' })
    await expect(panel.getByRole('heading', { name: new RegExp(`^${escapeRegExp(`${middle.start}–${middle.end}`)}`) })).toBeVisible()
    const bookings = panel.getByRole('region', { name: '預約名單' })
    const row = bookings.getByRole('listitem').filter({ has: page.getByRole('link', { name: reference, exact: true }) })
    await expect(row).toContainText(applicant.name)
    await row.getByRole('link', { name: reference, exact: true }).click()
    await expect(page.getByRole('heading', { name: `預約 ${reference}` })).toBeVisible()
  })

  test('改期：選新的開始時段與「連續預約的時段數」2，原本的時段釋放、新的兩個時段被占用', async ({ page, db, request, unique, loginAs }) => {
    const service = await enableMultiSlotBooking(db, request)
    const original = await createConsecutiveSlots(db, { serviceIds: [service.serviceId], count: 3 })
    const target = await createConsecutiveSlots(db, { serviceIds: [service.serviceId], count: 3 })
    const reference = await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: original[0]!.id,
      slotCount: 3,
      applicant: { name: unique.name('改期兩小時'), phone: randomMobile() },
    })
    const newSlots = [target[1]!, target[2]!]
    const oldRange = adminAppointmentTime(original)
    const newRange = adminAppointmentTime(newSlots)

    await loginAs('ADMIN')
    await openAppointmentFromList(page, reference)
    await page.getByRole('complementary', { name: '預約操作' }).getByRole('button', { name: '改期' }).click()
    const panel = page.getByRole('form', { name: '改期' })
    await expect(panel).toBeVisible()
    // 服務開啟連續預約時，時段清單的標題是「新的開始時段」
    await expect(panel.getByRole('group', { name: /^新的開始時段/ })).toBeVisible()

    // 時段依日期分組；從目標日期的群組選第二個時段作為新的開始
    const dateGroup = panel.getByText(adminCalendarDay(target[1]!.date), { exact: true }).locator('xpath=..')
    await chooseRadio(dateGroup, new RegExp(`^${target[1]!.start}–${target[1]!.end}`))
    const count = panel.getByRole('combobox', { name: /^連續預約的時段數/ })
    await expect(count).toBeVisible()
    await count.selectOption({ label: `2 個時段（${target[1]!.start}–${target[2]!.end}，2 小時）` })
    await expect(panel).toContainText(newRange)
    await expect(panel).toContainText('連續 2 個時段')

    await panel.getByLabel(/^改期原因/).fill('E2E：改成從第二個時段開始，連續兩小時')
    await panel.getByRole('button', { name: '確認改期' }).click()
    await expect(page.getByText(`新的安排為 ${newRange}`)).toBeVisible()
    await expect(panel).toBeHidden()

    // DB：第一個與最後一個時段、占用的時段都換成新的兩個，狀態回到待確認
    await expect
      .poll(async () => {
        const row = await findAppointmentByReference(db, reference)
        return row && { status: row.status, slotId: row.slotId, endSlotId: row.endSlotId }
      })
      .toEqual({ status: 'PENDING', slotId: target[1]!.id, endSlotId: target[2]!.id })
    const appointment = await findAppointmentByReference(db, reference)
    expect(await heldSlotIds(db, appointment!.id)).toEqual(newSlots.map((slot) => slot.id))
    // 原本的三個時段釋放；新的兩個時段被占用，目標的第一個時段不受影響
    for (const slot of original) expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(1)
    for (const slot of newSlots) expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(0)
    expect(await publicRemaining(request, service.serviceId, target[0]!.id)).toBe(1)

    // 詳細頁：目前安排與改期紀錄
    await expect(timeField(page, 2)).toContainText(newRange)
    await expect(timelineSlotRow(page, '改期')).toHaveText(`${oldRange} → ${newRange}`)
    await expect(timelineSlotRow(page, '民眾送出申請')).toHaveText(oldRange)
  })

  test('服務預約設定：勾選「可連續預約多個時段」並儲存，寫入資料庫並顯示在服務列表', async ({
    page,
    db,
    unique,
    loginAs,
    supervisorRequest,
  }) => {
    // 另建一個草稿服務（建立時自動產生預約設定），兩個 project 同時執行也不會改到同一筆
    const name = unique.name('E2E 連續預約服務')
    const entry = await createEntry(supervisorRequest, db, 'SERVICE', { slug: unique.slug('multi-service'), payload: { kind: 'SERVICE', name } })
    const before = await db.one<{ id: string; allow_multi_slot: boolean; booking_enabled: boolean }>(
      'select id, allow_multi_slot, booking_enabled from booking_services where content_entry_id = $1',
      [entry.id],
    )
    expect(before.allow_multi_slot).toBe(false)

    await loginAs('ADMIN')
    await page.goto(`/admin/booking-services/${before.id}`)
    const checkbox = page.getByRole('checkbox', { name: '可連續預約多個時段' })
    await expect(checkbox).not.toBeChecked()
    await checkbox.check()
    await page.getByRole('button', { name: '儲存預約設定' }).click()
    await expect(page.getByText(/可連續預約多個時段：開啟/)).toBeVisible()
    await expect(checkbox).toBeChecked()

    await expect
      .poll(async () => (await db.one<{ allow: boolean }>('select allow_multi_slot as allow from booking_services where id = $1', [before.id])).allow)
      .toBe(true)
    // 其他預約設定不變
    const after = await db.one<{ booking_enabled: boolean }>('select booking_enabled from booking_services where id = $1', [before.id])
    expect(after.booking_enabled).toBe(before.booking_enabled)

    // 重新載入仍為勾選；服務列表的「線上預約」欄標示可連續預約
    await page.reload()
    await expect(page.getByRole('checkbox', { name: '可連續預約多個時段' })).toBeChecked()
    await page.goto('/admin/booking-services')
    const row = page.locator('tr, li').filter({ hasText: name, visible: true })
    await expect(row).toContainText('可連續預約多個時段')
  })
})
