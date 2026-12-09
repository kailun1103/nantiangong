import { credentialsOf } from '../support/admins.ts'
import { callEndpoint, errorCode, getJson, readJson, readPath } from '../support/api.ts'
import {
  contentField,
  expectLoginPage,
  expectSaved,
  followLink,
  nameContaining,
  openDialog,
  previewPath,
  submitForReview,
  unpublishFromEditor,
} from '../support/admin-ui.ts'
import { taipeiDate } from '../support/booking.ts'
import { contentEndpoints, countContentAudit, createPublishedEvent, readEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { fetchPublicPage, metaContent, sitemapPaths } from '../support/public-site.ts'

/*
 * 必跑流程：管理員編輯草稿 → 送審 → 主管預覽／發布 → 匿名官網 SSR 更新（handoff §6、verification §4）。
 * 對應驗收：
 *   C01：已公開活動 autosave 後，匿名 API／SSR 仍是舊版，登入預覽顯示新稿。
 *   C02：ADMIN 沒有發布／下架／封存按鈕，API 回 403；SUPERVISOR 從待審清單完成發布並留紀錄。
 *   C03：發布後新請求的 SSR 文字、title、og:title、sitemap 立即正確（不需重新 build）；下架後 404。
 *   U05：正式 build 下「編輯活動 → 預覽 → 發布 → 匿名 SSR 更新」的部分。
 * 前置的已發布活動由主管 API 建立；被測的編輯、送審、發布都走畫面。
 */

test.describe('內容發布流程', () => {
  test('ADMIN 編輯已公開活動並送審，主管從待審清單預覽後發布，匿名 SSR 立即更新', async ({
    db,
    request,
    unique,
    createAdmin,
    openSession,
    supervisorRequest,
  }) => {
    const slug = unique.slug('event')
    const oldTitle = unique.name('E2E 秋季法會')
    const newTitle = unique.name('E2E 秋季法會改期公告')
    const entry = await createPublishedEvent(supervisorRequest, db, {
      title: oldTitle,
      slug,
      date: taipeiDate(10),
      summary: '發布流程測試用摘要',
    })
    const eventPath = `/events/${slug}`
    expect((await fetchPublicPage(request, eventPath)).body).toContain(oldTitle)

    // ADMIN 編輯草稿，autosave 顯示已儲存
    const editor = await createAdmin({ role: 'ADMIN' })
    const adminPage = await openSession(credentialsOf(editor))
    await adminPage.goto(`/admin/content/events/${entry.id}`)
    const title = contentField(adminPage, '標題')
    await expect(title).toHaveValue(oldTitle)
    await title.fill(newTitle)
    await expectSaved(adminPage)
    await expect.poll(async () => readPath((await readEntry(db, entry.id)).draftPayload, 'title')).toBe(newTitle)

    // C01：匿名 API 與 SSR 仍是公開版本
    const during = await fetchPublicPage(request, eventPath)
    expect(during.body).toContain(oldTitle)
    expect(during.body).not.toContain(newTitle)
    const publicApi = await getJson(request, `/api/v1/public/events/${slug}`)
    expect(readPath(publicApi.body, 'data.title')).toBe(oldTitle)

    // C01：登入預覽顯示新稿；未登入開預覽網址被導向登入頁
    const preview = await followLink(adminPage, adminPage.getByRole('link', { name: /預覽草稿/ }))
    await expect(preview.getByRole('heading', { level: 1, name: newTitle })).toBeVisible()
    if (preview !== adminPage) await preview.close()
    else await adminPage.goBack()
    const anonymous = await openSession()
    await anonymous.goto(previewPath('event', entry.id))
    await expectLoginPage(anonymous)

    // C02：ADMIN 沒有發布按鈕，直接呼叫發布 API 回 403
    await expect(adminPage.getByRole('button', { name: '發布', exact: true })).toHaveCount(0)
    const { draftVersion } = await readEntry(db, entry.id)
    const forbidden = await callEndpoint(adminPage.context().request, contentEndpoints.publish('EVENT', entry.id), {
      expectedVersion: draftVersion,
    })
    expect(forbidden.status()).toBe(403)
    expect(errorCode(await readJson(forbidden))).toBe('FORBIDDEN')

    await submitForReview(adminPage)
    // 編輯頁狀態欄「送審」的值為「待審（草稿 vN，送審者，時間）」；只比對開頭，取可見者
    await expect(adminPage.getByRole('definition').filter({ hasText: /^待審（/, visible: true }).first()).toBeVisible()
    expect((await readEntry(db, entry.id)).reviewRequestedVersion).not.toBeNull()

    // SUPERVISOR：待審清單 → 預覽 → 發布
    const supervisor = await createAdmin({ role: 'SUPERVISOR' })
    const reviewer = await openSession(credentialsOf(supervisor))
    await reviewer.goto('/admin/review')
    const reviewPreview = await followLink(reviewer, reviewer.getByRole('link', { name: nameContaining('預覽', newTitle) }))
    await expect(reviewPreview.getByRole('heading', { level: 1, name: newTitle })).toBeVisible()
    if (reviewPreview !== reviewer) await reviewPreview.close()
    else await reviewer.goto('/admin/review')

    await reviewer.getByRole('button', { name: nameContaining('發布', newTitle) }).click()
    const dialog = openDialog(reviewer)
    await dialog.getByRole('button', { name: '發布', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect.poll(async () => readPath((await readEntry(db, entry.id)).publishedPayload, 'title')).toBe(newTitle)

    // C03：新的匿名請求，伺服器輸出已是新內容
    const after = await fetchPublicPage(request, eventPath)
    expect(after.status).toBe(200)
    expect(after.body).toContain(newTitle)
    expect(after.body).not.toContain(oldTitle)
    expect(after.title).toContain(newTitle)
    expect(metaContent(after.html, 'og:title')).toContain(newTitle)
    expect((await fetchPublicPage(request, '/events')).body).toContain(newTitle)
    expect(await sitemapPaths(request)).toContain(eventPath)

    // C02：發布紀錄的操作者是主管
    expect(await countContentAudit(db, entry.id, '%publish%', supervisor.id)).toBeGreaterThanOrEqual(1)
  })

  test('ADMIN 看不到下架與封存，API 回 403；主管下架後官網回 404 並移出 sitemap', async ({
    db,
    request,
    unique,
    createAdmin,
    openSession,
    supervisorRequest,
  }) => {
    const slug = unique.slug('event')
    const title = unique.name('E2E 下架測試法會')
    const entry = await createPublishedEvent(supervisorRequest, db, { title, slug, date: taipeiDate(11) })
    const eventPath = `/events/${slug}`
    expect((await fetchPublicPage(request, eventPath)).status).toBe(200)

    const admin = await createAdmin({ role: 'ADMIN' })
    const adminPage = await openSession(credentialsOf(admin))
    await adminPage.goto(`/admin/content/events/${entry.id}`)
    await expect(contentField(adminPage, '標題')).toHaveValue(title)
    for (const action of ['發布', '下架', '封存']) {
      await expect(adminPage.getByRole('button', { name: action, exact: true })).toHaveCount(0)
    }
    const { draftVersion } = await readEntry(db, entry.id)
    for (const target of [contentEndpoints.unpublish('EVENT', entry.id), contentEndpoints.archive('EVENT', entry.id)]) {
      const response = await callEndpoint(adminPage.context().request, target, { expectedVersion: draftVersion, reason: 'E2E 權限測試' })
      expect(response.status(), `${target.method} ${target.path}`).toBe(403)
    }
    expect((await readEntry(db, entry.id)).publishedRevisionId).not.toBeNull()

    const supervisor = await createAdmin({ role: 'SUPERVISOR' })
    const supervisorPage = await openSession(credentialsOf(supervisor))
    await supervisorPage.goto(`/admin/content/events/${entry.id}`)
    await unpublishFromEditor(supervisorPage, 'E2E：活動取消，暫停公開')
    await expect.poll(async () => (await readEntry(db, entry.id)).publishedRevisionId).toBeNull()

    expect((await fetchPublicPage(request, eventPath)).status).toBe(404)
    expect((await getJson(request, `/api/v1/public/events/${slug}`)).status).toBe(404)
    expect(await sitemapPaths(request)).not.toContain(eventPath)
    expect((await fetchPublicPage(request, '/events')).body).not.toContain(title)
  })
})
