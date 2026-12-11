import { credentialsOf } from '../support/admins.ts'
import {
  adminAppointmentTime,
  bookingForm,
  chooseRadio,
  clickNext,
  createConsecutiveSlots,
  durationOptionName,
  enableMultiSlotBooking,
  expectBookingStep,
  fillApplicant,
  findAppointmentByReference,
  heldSlotIds,
  openPublicSlotsOn,
  publicRangeSummary,
  publicRemaining,
  publicTimeSpan,
  randomMobile,
  readReceiptReference,
  slotOptionName,
} from '../support/booking.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * 連續預約多個時段：民眾在官網選開始的時段與「要預約多久？」，送出後回執與後台都顯示整段時間。
 * 服務使用 db:seed 的「命盤論事」（enableMultiSlotBooking 打開線上預約與連續預約），
 * 每個測試自建三個相接的一小時時段（名額各 1），可與其他 spec 平行執行。
 * 手機版即 mobile-chromium（390px）project。
 */

test('民眾連續預約兩小時：摘要、確認與回執顯示整段時間；被占用的時段顯示「已預約」；後台列表顯示兩小時', async ({
  page,
  db,
  request,
  unique,
  createAdmin,
  openSession,
}) => {
  const service = await enableMultiSlotBooking(db, request)
  const slots = await createConsecutiveSlots(db, { serviceIds: [service.serviceId], count: 3 })
  const chosen = slots.slice(0, 2)
  const [first, second, third] = slots
  if (!first || !second || !third) throw new Error('連續時段建立不完整')
  const applicant = { name: unique.name('連續兩小時信眾'), phone: randomMobile() }

  // 第 2 步：選日期與開始的時段，再選長度
  await openPublicSlotsOn(page, service, first)
  await expect(page.getByText('這項服務可以連續預約多個時段：先選開始的時段，再選要預約多久。')).toBeVisible()
  await chooseRadio(page, slotOptionName(first))
  const length = page.getByRole('group', { name: '要預約多久？' })
  await expect(length).toBeVisible()
  // 預設一個時段
  await expect(length.getByRole('radio', { name: durationOptionName([first]), exact: true })).toBeChecked()
  await expect(page.locator('#slot-count-hint')).toContainText(`從 ${first.start} 開始，最多可以連續預約`)

  await chooseRadio(length, durationOptionName(chosen))
  await expect(page.getByText(`您選的時間：${publicRangeSummary(chosen)}`)).toBeVisible()
  // 第二個時段包含在所選時間內（不只靠顏色：可存取名稱與「已包含」文字）
  await expect(
    page.getByRole('radio', { name: new RegExp(`^${second.start} 到 ${second.end}，剩 1 位，已包含在您選的時間內`) }),
  ).toBeAttached()
  await clickNext(page)

  await expectBookingStep(page, 3)
  await fillApplicant(page, applicant)
  await clickNext(page)

  // 第 4 步：時段列顯示整段時間與總長度
  await expectBookingStep(page, 4)
  const review = bookingForm(page)
  await expect(review.locator('dt', { hasText: '時段' }).locator('xpath=following-sibling::dd[1]')).toHaveText(publicTimeSpan(chosen))
  await review.getByRole('button', { name: '送出申請' }).click()

  // 回執
  const reference = await readReceiptReference(page)
  await expect(page.locator('dt', { hasText: '時段' }).locator('xpath=following-sibling::dd[1]')).toHaveText(publicTimeSpan(chosen))

  const appointment = await findAppointmentByReference(db, reference)
  expect(appointment).toMatchObject({ status: 'PENDING', slotId: first.id, endSlotId: second.id })
  expect(await heldSlotIds(db, appointment?.id ?? '')).toEqual([first.id, second.id])
  expect(await publicRemaining(request, service.serviceId, first.id)).toBe(0)
  expect(await publicRemaining(request, service.serviceId, second.id)).toBe(0)
  expect(await publicRemaining(request, service.serviceId, third.id)).toBe(1)

  // 另一位民眾：被占用的兩個時段顯示「已預約」且不可選，第三個時段仍可預約
  const visitor = await openSession()
  await openPublicSlotsOn(visitor, service, first)
  for (const slot of chosen) {
    await expect(visitor.getByRole('radio', { name: slotOptionName(slot, '已預約') })).toBeDisabled()
  }
  await expect(visitor.getByRole('radio', { name: slotOptionName(third, '剩 1 位') })).toBeEnabled()

  // 後台列表：預約時間為整段兩小時
  const admin = await openSession(credentialsOf(await createAdmin({ role: 'ADMIN' })))
  await admin.goto('/admin/appointments')
  const search = admin.getByRole('search', { name: '篩選預約' })
  await search.getByLabel('搜尋').fill(reference)
  await search.getByRole('button', { name: '搜尋' }).click()
  await expect(admin.getByRole('link', { name: reference, exact: true })).toBeVisible()
  await expect(admin.getByText(adminAppointmentTime(chosen), { exact: true }).filter({ visible: true })).toHaveCount(1)
})
