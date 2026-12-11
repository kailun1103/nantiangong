import { credentialsOf } from '../support/admins.ts'
import { expect, test } from '../support/fixtures.ts'
import {
  bookingForm,
  changeAppointmentStatus,
  chooseRadio,
  clickNext,
  countStatusChanges,
  createPublicAppointment,
  createSlot,
  enableOnlineBooking,
  expectBookingStep,
  findAppointmentByReference,
  openAppointmentFromList,
  openPublicSlotsOn,
  publicRemaining,
  randomMobile,
  readReceiptReference,
  slotOptionName,
  walkToReview,
} from '../support/booking.ts'

/*
 * 必跑流程：民眾預約 → 主管確認／取消 → 名額更新（handoff §6、verification §4）。
 * 對應驗收：
 *   B03：PENDING 先占名額；確認不增加占用；取消只釋放一次。
 *   B06：四步驟完成（mobile-chromium 即 390px 手機）、時段剛被預約時退回時段步驟並保留聯絡資料。
 *   U05：正式 build 下「民眾申請 → 宮方確認」的部分。
 * 前置資料：db:seed 的「補運祭改」開啟線上預約，每個測試自建不重疊的時段。
 */

test.describe('預約流程：民眾申請與宮方處理', () => {
  test('民眾四步驟送出申請：顯示申請編號與「待宮方確認」，名額先被占用', async ({ page, db, request, unique }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })
    const applicant = { name: unique.name('測試信眾'), phone: randomMobile(), lineId: 'e2e-line-id', note: 'E2E 預約流程備註' }

    await walkToReview(page, { service, slot, applicant })
    const review = bookingForm(page)
    await expect(review.getByText(service.name)).toBeVisible()
    await expect(review.getByText(`${slot.start}–${slot.end}`)).toBeVisible()
    await expect(review.getByText(applicant.name)).toBeVisible()
    await review.getByRole('button', { name: '送出申請' }).click()

    const reference = await readReceiptReference(page)
    await expect(page.locator('dd', { hasText: '待宮方確認' })).toBeVisible()
    // 成功畫面只留回執，不再顯示申請人個資
    await expect(page.getByText(applicant.name)).toHaveCount(0)

    const appointment = await findAppointmentByReference(db, reference)
    expect(appointment).toMatchObject({ status: 'PENDING', slotId: slot.id })
    // B03：PENDING 即占用名額
    expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(1)

    // 個資不寫入瀏覽器儲存空間（admin-spec §5.3）
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))
    expect(stored).not.toContain(applicant.phone)
    expect(stored).not.toContain(applicant.name)
  })

  test('主管確認後名額維持占用，取消後釋放一次；公開時段跟著更新', async ({ page, db, request, unique, createAdmin, openSession }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })
    // 同一天另開一個時段，日期才維持可選，畫面上看得到已預約（沒有名額）的時段
    await createSlot(db, { serviceIds: [service.serviceId], capacity: 1, date: slot.date })
    const toConfirm = await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: slot.id,
      applicant: { name: unique.name('確認對象'), phone: randomMobile() },
    })
    const toCancel = await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: slot.id,
      applicant: { name: unique.name('取消對象'), phone: randomMobile() },
    })
    expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(0)

    await openPublicSlotsOn(page, service, slot)
    // 沒有名額的時段顯示「已預約」且不可選
    await expect(page.getByRole('radio', { name: slotOptionName(slot, '已預約') })).toBeDisabled()

    const supervisor = await createAdmin({ role: 'SUPERVISOR' })
    const admin = await openSession(credentialsOf(supervisor))

    // 確認：狀態改為已確認，名額不再增加占用
    await openAppointmentFromList(admin, toConfirm)
    await changeAppointmentStatus(admin, '確認預約')
    await expect(admin.getByText('已確認預約')).toBeVisible()
    expect((await findAppointmentByReference(db, toConfirm))?.status).toBe('CONFIRMED')
    expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(0)

    // 取消（需填原因）：釋放一個名額，且只釋放一次
    await openAppointmentFromList(admin, toCancel)
    await changeAppointmentStatus(admin, '取消預約', 'E2E：民眾來電取消')
    await expect(admin.getByText('已取消預約')).toBeVisible()
    const cancelled = await findAppointmentByReference(db, toCancel)
    expect(cancelled?.status).toBe('CANCELLED')
    expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(1)
    expect(await countStatusChanges(db, cancelled?.id ?? '', 'CANCELLED')).toBe(1)
    // 終態不再提供狀態操作
    await expect(admin.getByRole('complementary', { name: '預約操作' }).getByRole('button', { name: '取消預約' })).toHaveCount(0)

    // 民眾重新查詢：剩 1 位
    await openPublicSlotsOn(page, service, slot)
    await expect(page.getByRole('radio', { name: slotOptionName(slot, '剩 1 位') })).toBeEnabled()
  })

  test('送出前最後名額被搶走：退回時段步驟並保留聯絡資料，改選其他時段後成功', async ({ page, db, request, unique }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 1 })
    const backup = await createSlot(db, { serviceIds: [service.serviceId], capacity: 1, date: slot.date })
    const applicant = { name: unique.name('慢一步的信眾'), phone: randomMobile() }

    await walkToReview(page, { service, slot, applicant })
    // 另一位民眾先送出，用掉最後一個名額
    await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: slot.id,
      applicant: { name: unique.name('先送出的信眾'), phone: randomMobile() },
    })
    await bookingForm(page).getByRole('button', { name: '送出申請' }).click()

    await expectBookingStep(page, 2)
    await expect(page.getByText(/剛剛被預約了/)).toBeVisible()
    await expect(page.getByRole('radio', { name: slotOptionName(slot, '已預約') })).toBeDisabled()

    await chooseRadio(page, slotOptionName(backup))
    await clickNext(page)
    await expectBookingStep(page, 3)
    await expect(page.getByLabel('姓名')).toHaveValue(applicant.name)
    await expect(page.getByLabel('聯絡電話')).toHaveValue(applicant.phone)
    await clickNext(page)
    await expectBookingStep(page, 4)
    await bookingForm(page).getByRole('button', { name: '送出申請' }).click()

    const reference = await readReceiptReference(page)
    expect((await findAppointmentByReference(db, reference))?.slotId).toBe(backup.id)
    // 原時段沒有超收
    const active = await db.count(
      `select count(*)::int as count from appointments where slot_id = $1 and status in ('PENDING', 'CONFIRMED')`,
      [slot.id],
    )
    expect(active).toBe(1)
  })
})
