import type { APIRequestContext } from '@playwright/test'
import { errorCode, getJson, isRecord, readPath } from '../support/api.ts'
import { contentField, expectSaved, nameContaining, publishFromEditor } from '../support/admin-ui.ts'
import {
  createPublicAppointment,
  createSlot,
  findAppointmentByReference,
  openAppointmentFromList,
  randomMobile,
  submitPublicAppointment,
} from '../support/booking.ts'
import { findEntryBySlug } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * V01：新服務要先發布、開啟預約並配置時段才能申請；之後改服務文案不改變既有預約的身分（快照）。
 * 新增頁（服務名稱、網址代稱）→ 編輯頁補代表字與一句說明（ServiceForm；發布檢查要求）。預約設定頁依 booking-ui 回覆：
 * 「預約設定：{服務名}」連結、checkbox「開放線上預約」、按鈕「儲存預約設定」。
 * 時段以 DB helper 建立（時段頁的操作不在本流程範圍）。
 */

async function publicService(request: APIRequestContext, slug: string): Promise<Record<string, unknown> | undefined> {
  const { body } = await getJson(request, '/api/v1/public/services')
  const items = readPath(body, 'data')
  const found: unknown = Array.isArray(items) ? items.find((item) => isRecord(item) && item.slug === slug) : undefined
  return isRecord(found) ? found : undefined
}

test('新服務：發布、開啟預約並配置時段後才能申請；改名後既有預約仍保留申請時的服務名稱', async ({ page, db, request, unique, loginAs }) => {
  await loginAs('SUPERVISOR')
  const name = unique.name('E2E 祈福服務')
  const renamed = unique.name('E2E 祈福服務新名稱')
  const slug = unique.slug('service')

  await page.goto('/admin/content/services/new')
  await contentField(page, '服務名稱').fill(name)
  await contentField(page, '網址代稱').fill(slug)
  await page.getByRole('button', { name: '建立草稿' }).click()
  await expect(page).toHaveURL(/\/admin\/content\/services\/[0-9a-f-]{36}$/)
  const entry = await findEntryBySlug(db, 'SERVICE', slug)
  if (!entry) throw new Error('找不到新建立的服務')
  const bookingService = await db.one<{ id: string; booking_enabled: boolean }>(
    'select id, booking_enabled from booking_services where content_entry_id = $1',
    [entry.id],
  )
  expect(bookingService.booking_enabled).toBe(false)

  await contentField(page, '代表字').fill('祈')
  await contentField(page, '一句說明').fill('E2E 測試用服務。')
  await expectSaved(page)

  // 未發布：公開清單沒有這個服務
  expect(await publicService(request, slug)).toBeUndefined()
  await publishFromEditor(page)
  await expect.poll(async () => readPath(await publicService(request, slug), 'booking.enabled')).toBe(false)

  // 已發布、已有時段，但尚未開啟預約：申請被拒
  const slot = await createSlot(db, { serviceIds: [bookingService.id], capacity: 2 })
  const rejected = await submitPublicAppointment(request, {
    serviceId: bookingService.id,
    slotId: slot.id,
    applicant: { name: unique.name('太早申請'), phone: randomMobile() },
  })
  expect(rejected.response.status()).toBeGreaterThanOrEqual(400)
  expect(errorCode(rejected.body)).toBe('SERVICE_UNAVAILABLE')

  // 開啟線上預約
  await page.goto('/admin/booking-services')
  // 可存取名稱為「預約設定 ：{服務名}」（服務名在 sr-only 內，前面多一個空白），以包含比對
  await page.getByRole('link', { name: nameContaining('預約設定', `：${name}`) }).click()
  await page.getByLabel('開放線上預約').check()
  await page.getByRole('button', { name: /儲存預約設定/ }).click()
  await expect
    .poll(async () => (await db.one<{ enabled: boolean }>('select booking_enabled as enabled from booking_services where id = $1', [bookingService.id])).enabled)
    .toBe(true)

  // 官網預約第一步出現此服務，並能完成申請
  await page.goto('/appointment')
  await expect(page.getByRole('radio', { name: nameContaining(name) })).toBeAttached()
  const reference = await createPublicAppointment(request, {
    serviceId: bookingService.id,
    slotId: slot.id,
    applicant: { name: unique.name('服務申請人'), phone: randomMobile() },
  })

  // 改服務名稱並發布：既有預約的身分與快照不變
  await page.goto(`/admin/content/services/${entry.id}`)
  await contentField(page, '服務名稱').fill(renamed)
  await expectSaved(page)
  await publishFromEditor(page)
  await expect.poll(async () => readPath(await publicService(request, slug), 'name')).toBe(renamed)

  const appointment = await findAppointmentByReference(db, reference)
  expect(appointment?.serviceNameSnapshot).toBe(name)
  const serviceOfAppointment = await db.one<{ service_id: string }>('select service_id from appointments where reference = $1', [reference])
  expect(serviceOfAppointment.service_id).toBe(bookingService.id)

  await openAppointmentFromList(page, reference)
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible()
})
