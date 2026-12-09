import { credentialsOf } from '../support/admins.ts'
import { readPath } from '../support/api.ts'
import { confirmDialog, contentField, expectSaved } from '../support/admin-ui.ts'
import { taipeiDate } from '../support/booking.ts'
import { createEventDraft, readEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'

/*
 * C04：兩人編輯同一份草稿（同一 version），較晚提交者收到 409 衝突畫面，
 * 自己的輸入保留在欄位中、伺服器內容沒有被無聲覆蓋；重新載入須由使用者選擇。
 * 兩位管理員各自一個 browser context。
 */

test('兩人同時編輯同一草稿：較晚儲存者看到版本衝突，輸入保留，不會無聲覆蓋', async ({
  db,
  unique,
  createAdmin,
  openSession,
  supervisorRequest,
}) => {
  const entry = await createEventDraft(supervisorRequest, db, {
    title: unique.name('E2E 衝突測試活動'),
    slug: unique.slug('conflict'),
    date: taipeiDate(14),
    location: '原始地點',
    summary: '原始摘要',
  })
  const first = await openSession(credentialsOf(await createAdmin({ role: 'ADMIN' })))
  const second = await openSession(credentialsOf(await createAdmin({ role: 'ADMIN' })))
  for (const page of [first, second]) {
    await page.goto(`/admin/content/events/${entry.id}`)
    await expect(contentField(page, '摘要')).toHaveValue('原始摘要')
  }

  // 第一位先改地點並儲存成功
  const firstLocation = `第一位的地點 ${unique.suffix}`
  await contentField(first, '地點').fill(firstLocation)
  await expectSaved(first)
  await expect.poll(async () => readPath((await readEntry(db, entry.id)).draftPayload, 'location')).toBe(firstLocation)

  // 第二位仍拿舊 version 改摘要：收到衝突，停止自動覆寫
  const secondSummary = `第二位尚未儲存的摘要 ${unique.suffix}`
  await contentField(second, '摘要').fill(secondSummary)
  await expect(second.getByRole('alert').filter({ hasText: '版本衝突' })).toBeVisible({ timeout: 20_000 })
  await expect(contentField(second, '摘要')).toHaveValue(secondSummary)

  const afterConflict = await readEntry(db, entry.id)
  expect(readPath(afterConflict.draftPayload, 'location')).toBe(firstLocation)
  expect(readPath(afterConflict.draftPayload, 'summary')).toBe('原始摘要')

  // 由使用者選擇重新載入伺服器版本
  await second.getByRole('button', { name: '重新載入伺服器版本' }).click()
  await confirmDialog(second, '重新載入')
  await expect(contentField(second, '地點')).toHaveValue(firstLocation)
  await expect(contentField(second, '摘要')).toHaveValue('原始摘要')
})
