import { credentialsOf } from '../support/admins.ts'
import { callEndpoint, errorCode, getJson, readJson, readPath } from '../support/api.ts'
import {
  contentField,
  expectLoginPage,
  expectSaved,
  followLink,
  NO_PUBLISH_PERMISSION_TEXT,
  previewPath,
  publishFromEditor,
  unpublishFromEditor,
} from '../support/admin-ui.ts'
import { taipeiDate } from '../support/booking.ts'
import { contentEndpoints, countContentAudit, createPublishedEvent, readEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { fetchPublicPage, metaContent, sitemapPaths } from '../support/public-site.ts'

/*
 * 必跑流程：管理員編輯草稿 → 預覽 → 發布 → 匿名官網 SSR 更新（handoff §6、verification §4）。
 * 後台只有一種身分「管理員」（內部值 SUPERVISOR），改完直接發布，沒有送審步驟；
 * 一次發布多項的「發布變更」頁另見 publish-changes.spec.ts。
 * 對應驗收：
 *   C01：已公開活動 autosave 後，匿名 API／SSR 仍是舊版，登入預覽顯示新稿。
 *   C02：舊的「一般管理員」（ADMIN）帳號沒有發布／下架／封存按鈕，API 回 403；管理員發布並留紀錄。
 *   C03：發布後新請求的 SSR 文字、title、og:title、sitemap 立即正確（不需重新 build）；下架後 404。
 *   U05：正式 build 下「編輯活動 → 預覽 → 發布 → 匿名 SSR 更新」的部分。
 * 前置的已發布活動由管理員 API 建立；被測的編輯、發布、下架都走畫面。
 */

test.describe('內容發布流程', () => {
  test('管理員編輯已公開活動、預覽後在編輯頁發布，匿名 SSR 立即更新；舊的一般管理員帳號不能發布', async ({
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

    // 管理員編輯草稿，autosave 顯示已儲存；沒有送審步驟
    const editor = await createAdmin({ role: 'SUPERVISOR' })
    const editorPage = await openSession(credentialsOf(editor))
    await editorPage.goto(`/admin/content/events/${entry.id}`)
    const title = contentField(editorPage, '標題')
    await expect(title).toHaveValue(oldTitle)
    await title.fill(newTitle)
    await expectSaved(editorPage)
    await expect.poll(async () => readPath((await readEntry(db, entry.id)).draftPayload, 'title')).toBe(newTitle)
    await expect(editorPage.getByRole('button', { name: /送審/ })).toHaveCount(0)

    // C01：匿名 API 與 SSR 仍是公開版本
    const during = await fetchPublicPage(request, eventPath)
    expect(during.body).toContain(oldTitle)
    expect(during.body).not.toContain(newTitle)
    const publicApi = await getJson(request, `/api/v1/public/events/${slug}`)
    expect(readPath(publicApi.body, 'data.title')).toBe(oldTitle)

    // C01：登入預覽顯示新稿；未登入開預覽網址被導向登入頁
    const preview = await followLink(editorPage, editorPage.getByRole('link', { name: /預覽草稿/ }))
    await expect(preview.getByRole('heading', { level: 1, name: newTitle })).toBeVisible()
    if (preview !== editorPage) await preview.close()
    else await editorPage.goBack()
    const anonymous = await openSession()
    await anonymous.goto(previewPath('event', entry.id))
    await expectLoginPage(anonymous)

    // C02：舊的一般管理員帳號只看到說明、沒有發布按鈕，直接呼叫發布 API 回 403
    const legacy = await createAdmin({ role: 'ADMIN' })
    const legacyPage = await openSession(credentialsOf(legacy))
    await legacyPage.goto(`/admin/content/events/${entry.id}`)
    await expect(contentField(legacyPage, '標題')).toHaveValue(newTitle)
    await expect(legacyPage.getByText(NO_PUBLISH_PERMISSION_TEXT).filter({ visible: true }).first()).toBeVisible()
    await expect(legacyPage.getByRole('button', { name: '發布', exact: true })).toHaveCount(0)
    const { draftVersion } = await readEntry(db, entry.id)
    const forbidden = await callEndpoint(legacyPage.context().request, contentEndpoints.publish('EVENT', entry.id), {
      expectedVersion: draftVersion,
    })
    expect(forbidden.status()).toBe(403)
    expect(errorCode(await readJson(forbidden))).toBe('FORBIDDEN')
    expect((await readEntry(db, entry.id)).publishedPayload).toMatchObject({ title: oldTitle })

    // 管理員在編輯頁發布（對話框先跑發布前檢查）
    await publishFromEditor(editorPage)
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

    // C02：發布紀錄的操作者是這位管理員
    expect(await countContentAudit(db, entry.id, '%publish%', editor.id)).toBeGreaterThanOrEqual(1)
  })

  test('舊的一般管理員帳號看不到發布、下架與封存，API 回 403；管理員下架後官網回 404 並移出 sitemap', async ({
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
    await expect(adminPage.getByText(NO_PUBLISH_PERMISSION_TEXT).filter({ visible: true }).first()).toBeVisible()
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
