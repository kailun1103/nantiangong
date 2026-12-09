import {
  createPublicAppointment,
  createSlot,
  DEFAULT_BOOKING_SERVICE_SLUG,
  enableOnlineBooking,
  findAppointmentByReference,
  randomMobile,
  taipeiDate,
} from '../support/booking.ts'
import { createPublishedEvent } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { fetchPublicPage } from '../support/public-site.ts'

/*
 * U04：正式 build 以 npm start 執行時，直接開官網詳細頁與後台深層頁、刷新與返回都正常。
 * 首頁 SSR、/admin 導向登入與 404 見 smoke.spec.ts。
 */

test.describe('直接開網址、刷新與返回', () => {
  test('官網服務與活動詳細頁：直接開啟為 SSR，刷新與返回正常', async ({ page, db, request, unique, supervisorRequest }) => {
    const service = await enableOnlineBooking(db, request)
    const servicePath = `/services/${DEFAULT_BOOKING_SERVICE_SLUG}`
    const serviceHtml = await fetchPublicPage(request, servicePath)
    expect(serviceHtml.status).toBe(200)
    expect(serviceHtml.body).toContain(service.name)

    const title = unique.name('E2E 深層連結法會')
    const slug = unique.slug('deep-event')
    await createPublishedEvent(supervisorRequest, db, { title, slug, date: taipeiDate(15) })
    const eventHtml = await fetchPublicPage(request, `/events/${slug}`)
    expect(eventHtml.status).toBe(200)
    expect(eventHtml.body).toContain(title)

    await page.goto(`/events/${slug}`)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()

    // 從列表點進詳細頁，再按返回
    await page.goto('/events')
    await page.getByRole('link', { name: title }).first().click()
    await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
    await page.goBack()
    await expect(page).toHaveURL(/\/events$/)
    await expect(page.getByRole('heading', { level: 1, name: '法會活動' })).toBeVisible()
  })

  test('後台預約詳細頁：登入後直接開啟、刷新與返回列表正常', async ({ page, db, request, unique, loginAs }) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 1 })
    const reference = await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: slot.id,
      applicant: { name: unique.name('深層連結對象'), phone: randomMobile() },
    })
    const appointment = await findAppointmentByReference(db, reference)
    if (!appointment) throw new Error('找不到剛建立的預約')
    await loginAs('ADMIN')

    const detailPath = `/admin/appointments/${appointment.id}`
    await page.goto(detailPath)
    const heading = page.getByRole('heading', { name: `預約 ${reference}` })
    await expect(heading).toBeVisible()
    await page.reload()
    await expect(heading).toBeVisible()

    await page.goto('/admin/appointments')
    await expect(page.getByRole('heading', { name: '預約管理' })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`${detailPath}$`))
    await expect(heading).toBeVisible()
    await page.goForward()
    await expect(page.getByRole('heading', { name: '預約管理' })).toBeVisible()
  })
})
