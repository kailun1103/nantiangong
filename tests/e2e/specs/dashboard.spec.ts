import { expect, test } from '../support/fixtures.ts'
import {
  createSlot,
  enableOnlineBooking,
  findAppointmentByReference,
  insertPendingAppointment,
  publicRemaining,
  randomMobile,
} from '../support/booking.ts'

/*
 * D01：超過 24 小時的 PENDING 預約——總覽提醒與列表筆數一致，點提醒可看到該預約，狀態與名額保留。
 * 「建立時間在 25 小時前」無法經公開 API 造出，依 verification §5 以 DB helper 建立。
 * 兩個 project 會同時新增逾時預約，因此筆數比對以 toPass 重試到兩邊讀到同一時點的值。
 */

function readCount(text: string, pattern: RegExp): number {
  const match = pattern.exec(text.replace(/\s+/g, ' '))
  if (!match?.[1]) throw new Error(`找不到筆數：「${text}」`)
  return Number(match[1])
}

test('等待逾 24 小時的待確認預約：總覽與列表筆數一致，可點進該預約，狀態與名額不變', async ({ page, db, request, unique, loginAs }) => {
  const service = await enableOnlineBooking(db, request)
  const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })
  const overdue = await insertPendingAppointment(db, {
    service,
    slot,
    applicant: { name: unique.name('逾時未確認'), phone: randomMobile() },
    createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
  })
  await loginAs('ADMIN')

  await expect(async () => {
    await page.goto('/admin')
    const reminder = page.getByRole('link', { name: /逾\s*24\s*小時/ })
    const dashboardCount = readCount(await reminder.innerText(), /逾\s*24\s*小時\D*(\d+)/)
    expect(dashboardCount).toBeGreaterThanOrEqual(1)

    await reminder.click()
    await expect(page).toHaveURL(/[?&]overdue=true/)
    const total = page.getByText(/^共 \d+ 筆/)
    const listCount = readCount(await total.innerText(), /共 (\d+) 筆/)
    expect(listCount).toBe(dashboardCount)
  }).toPass({ timeout: 45_000 })

  // 逾時清單依建立時間由舊到新，剛建立的逾時預約會在第一頁
  // 預約編號欄就是詳細頁連結（桌面與手機都有）
  await page.getByRole('link', { name: overdue.reference, exact: true }).click()
  await expect(page.getByRole('heading', { name: `預約 ${overdue.reference}` })).toBeVisible()
  await expect(page.getByText('待確認').first()).toBeVisible()

  // 只提醒、不自動失效：狀態與占用名額不變
  expect((await findAppointmentByReference(db, overdue.reference))?.status).toBe('PENDING')
  expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(1)
})
