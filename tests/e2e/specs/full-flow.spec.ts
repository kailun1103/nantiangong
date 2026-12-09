import { credentialsOf } from '../support/admins.ts'
import { readPath } from '../support/api.ts'
import { contentField, expectSaved, followLink, nameContaining, openDialog, submitForReview } from '../support/admin-ui.ts'
import {
  bookingForm,
  changeAppointmentStatus,
  createSlot,
  enableOnlineBooking,
  findAppointmentByReference,
  openAppointmentFromList,
  publicRemaining,
  randomMobile,
  readReceiptReference,
  taipeiDate,
  walkToReview,
} from '../support/booking.ts'
import { createPublishedEvent, readEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { fetchPublicPage, metaContent } from '../support/public-site.ts'

/*
 * U05：正式模式一次走完「民眾申請 → 宮方確認 → 編輯活動 → 預覽 → 發布 → 匿名 SSR 更新」，
 * 對正式 build（npm run build 後的 start）執行，不依賴 dev server。三個角色各自一個 browser context。
 * 各段落的細部驗證分別在 booking-flow.spec.ts 與 content-publish.spec.ts。
 */

test.setTimeout(150_000)

test('正式模式完整流程：民眾申請 → 主管確認 → 管理員編輯活動並送審 → 主管預覽、發布 → 匿名 SSR 更新', async ({
  page,
  db,
  request,
  unique,
  createAdmin,
  openSession,
  supervisorRequest,
}) => {
  // 1. 民眾申請
  const service = await enableOnlineBooking(db, request)
  const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 1 })
  await walkToReview(page, { service, slot, applicant: { name: unique.name('完整流程信眾'), phone: randomMobile() } })
  await bookingForm(page).getByRole('button', { name: '送出申請' }).click()
  const reference = await readReceiptReference(page)
  expect(await publicRemaining(request, service.serviceId, slot.id)).toBe(0)

  // 2. 宮方（主管）確認
  const supervisor = await createAdmin({ role: 'SUPERVISOR' })
  const supervisorPage = await openSession(credentialsOf(supervisor))
  await openAppointmentFromList(supervisorPage, reference)
  await changeAppointmentStatus(supervisorPage, '確認預約')
  expect((await findAppointmentByReference(db, reference))?.status).toBe('CONFIRMED')

  // 3. 管理員編輯已公開活動並送審
  const slug = unique.slug('full-flow')
  const oldTitle = unique.name('E2E 完整流程法會')
  const newTitle = unique.name('E2E 完整流程法會更新')
  const entry = await createPublishedEvent(supervisorRequest, db, { title: oldTitle, slug, date: taipeiDate(16), summary: '完整流程摘要' })
  const editorPage = await openSession(credentialsOf(await createAdmin({ role: 'ADMIN' })))
  await editorPage.goto(`/admin/content/events/${entry.id}`)
  await contentField(editorPage, '標題').fill(newTitle)
  await expectSaved(editorPage)
  const preview = await followLink(editorPage, editorPage.getByRole('link', { name: /預覽草稿/ }))
  await expect(preview.getByRole('heading', { level: 1, name: newTitle })).toBeVisible()
  if (preview !== editorPage) await preview.close()
  else await editorPage.goBack()
  await submitForReview(editorPage)
  expect((await fetchPublicPage(request, `/events/${slug}`)).body).toContain(oldTitle)

  // 4. 主管從待審清單預覽並發布
  await supervisorPage.goto('/admin/review')
  const reviewPreview = await followLink(supervisorPage, supervisorPage.getByRole('link', { name: nameContaining('預覽', newTitle) }))
  await expect(reviewPreview.getByRole('heading', { level: 1, name: newTitle })).toBeVisible()
  if (reviewPreview !== supervisorPage) await reviewPreview.close()
  else await supervisorPage.goto('/admin/review')
  await supervisorPage.getByRole('button', { name: nameContaining('發布', newTitle) }).click()
  const dialog = openDialog(supervisorPage)
  await dialog.getByRole('button', { name: '發布', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => readPath((await readEntry(db, entry.id)).publishedPayload, 'title')).toBe(newTitle)

  // 5. 匿名 SSR 立即更新（同一個正式 build，未重新建置）
  const after = await fetchPublicPage(request, `/events/${slug}`)
  expect(after.status).toBe(200)
  expect(after.body).toContain(newTitle)
  expect(after.title).toContain(newTitle)
  expect(metaContent(after.html, 'og:title')).toContain(newTitle)
})
