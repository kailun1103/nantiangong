import { nameContaining } from '../support/admin-ui.ts'
import { expect, test } from '../support/fixtures.ts'
import {
  bookingForm,
  chooseRadio,
  clickNext,
  createSlot,
  dateOptionName,
  enableOnlineBooking,
  expectBookingStep,
  findAppointmentByReference,
  getPublicSlot,
  randomMobile,
  readReceiptReference,
  slotOptionName,
  walkToReview,
} from '../support/booking.ts'

/*
 * B06：民眾預約的錯誤情境——驗證錯誤、暫停受理、網路失敗重送，以及公開回應不含內部資料。
 * 時段剛被預約時退回時段步驟在 booking-flow.spec.ts，連續預約多個時段在 multi-slot-public.spec.ts；
 * 手機版即 mobile-chromium（390px）project。
 * 網路失敗依 verification §5 以 page.route 模擬：請求照常送到真實 API，只把回應改成連線中斷，
 * 驗證重送沿用同一個 Idempotency-Key 且只建立一筆申請（不以 mock 取代後端）。
 */

test.describe('公開預約：錯誤情境', () => {
  test('未選擇或格式錯誤時，在欄位旁提示並聚焦第一個錯誤；暫停受理的時段不可選', async ({ page, db, request }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })
    const closed = await createSlot(db, { serviceIds: [service.serviceId], capacity: 2, date: slot.date, isOpen: false })

    await page.goto('/appointment')
    await expectBookingStep(page, 1)
    await clickNext(page)
    await expect(page.getByText('請選擇服務項目')).toBeVisible()
    await expectBookingStep(page, 1)

    await chooseRadio(page, nameContaining(service.name))
    await clickNext(page)
    await expectBookingStep(page, 2)
    await clickNext(page)
    await expect(page.getByText('請選擇預約日期')).toBeVisible()

    await chooseRadio(page, dateOptionName(slot))
    await expect(page.getByRole('radio', { name: slotOptionName(closed, '暫停受理') })).toBeDisabled()
    await clickNext(page)
    await expect(page.getByText('請選擇預約時段')).toBeVisible()
    await chooseRadio(page, slotOptionName(slot))
    await clickNext(page)

    await expectBookingStep(page, 3)
    await clickNext(page)
    const name = page.getByLabel('姓名')
    await expect(page.getByText('請填寫姓名')).toBeVisible()
    await expect(name).toBeFocused()
    await expect(name).toHaveAttribute('aria-invalid', 'true')

    await name.fill('格式測試')
    await page.getByLabel('聯絡電話').fill('123')
    await clickNext(page)
    await expect(page.getByText(/電話格式不正確/)).toBeVisible()
    await expect(page.getByLabel('聯絡電話')).toBeFocused()
    await expectBookingStep(page, 3)
  })

  test('送出時網路中斷：資料保留，重送沿用同一個防重 key，只建立一筆申請；回執不含個資', async ({ page, db, request, unique }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 3 })
    const applicant = { name: unique.name('斷線信眾'), phone: randomMobile(), lineId: 'e2e-offline', note: '網路中斷測試' }

    await walkToReview(page, { service, slot, applicant })

    const keys: string[] = []
    let dropped = false
    await page.route('**/api/v1/appointments', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      keys.push(route.request().headers()['idempotency-key'] ?? '')
      if (dropped) return route.fallback()
      dropped = true
      // 請求確實送到 API 並建立申請，只讓瀏覽器收不到回應
      await route.fetch()
      await route.abort('connectionreset')
    })

    const submit = bookingForm(page).getByRole('button', { name: '送出申請' })
    await submit.click()
    await expect(page.getByRole('alert').filter({ hasText: '網路連線中斷' })).toBeVisible()
    await expectBookingStep(page, 4)
    await expect(bookingForm(page).getByText(applicant.name)).toBeVisible()

    const receiptResponse = page.waitForResponse(
      (response) => response.url().endsWith('/api/v1/appointments') && response.request().method() === 'POST',
    )
    await submit.click()
    const response = await receiptResponse
    const reference = await readReceiptReference(page)

    expect(keys).toHaveLength(2)
    expect(keys[0]).not.toBe('')
    expect(keys[1]).toBe(keys[0])
    const created = await db.count(`select count(*)::int as count from appointments where phone_normalized = $1`, [applicant.phone])
    expect(created).toBe(1)
    expect((await findAppointmentByReference(db, reference))?.status).toBe('PENDING')

    // 公開回執只有編號、狀態與申請項目
    const receiptText = JSON.stringify(await response.json())
    for (const secret of [applicant.name, applicant.phone, applicant.lineId, applicant.note]) {
      expect(receiptText).not.toContain(secret)
    }
    expect(receiptText).not.toMatch(/internalNote|idempotency|requestHash/i)

    // 公開時段只有名額，不含申請人資料
    const publicSlot = JSON.stringify(await getPublicSlot(request, service.serviceId, slot.id))
    expect(publicSlot).not.toContain(applicant.name)
    expect(publicSlot).not.toContain(applicant.phone)
  })
})
