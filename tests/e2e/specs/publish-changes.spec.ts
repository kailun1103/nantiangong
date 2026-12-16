import type { APIRequestContext } from '@playwright/test'
import { credentialsOf } from '../support/admins.ts'
import { getJson, isRecord, readPath } from '../support/api.ts'
import {
  adminNav,
  allPublishedLink,
  contentField,
  nameContaining,
  pendingChangeCard,
  pendingChangeCheckbox,
  pendingChangesLink,
  publishBarStatus,
  showOnlyPendingChanges,
} from '../support/admin-ui.ts'
import { taipeiDate } from '../support/booking.ts'
import {
  createEntry,
  createEventDraft,
  createPublishedEvent,
  eventPayload,
  readEntry,
  restorePublishedPayload,
  saveDraft,
  singletonEntry,
  type ContentEntryState,
} from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { fetchPublicPage } from '../support/public-site.ts'

/*
 * 發布變更（/admin/publish）：一次查看並發布所有還沒發布的修改（components/admin/content/publish-all/*）。
 * - 每個後台頁面的頂列都有「發布變更」連結並帶數量（sr-only「（N 項還沒發布）」），沒有待發布時改為「全部已發布」；
 * - 清單依區塊分組（h2「服務介紹 1 項」…），預設全部勾選；不含封存與下架中的內容；
 * - 發布前檢查沒通過的項目不能勾選，寫出原因與「去補上」連結；
 * - 首頁精選了還沒上線的服務時，只要服務也勾選就「會和「服務」一起發布」（先發布多筆內容，再發布首頁）；
 *   取消勾選服務，首頁就改為不能發布並寫出原因；
 * - 「發布勾選的 N 項」逐筆發布，完成後顯示「發布結果：成功 N 項・失敗 M 項」，發布成功的項目從清單消失。
 * 平行執行時其他測試的草稿也會列在這頁：以 showOnlyPendingChanges 只顯示本測試建立的內容（回應仍來自真的 API），
 * 頂列數量與「全部已發布」才可預期，按下發布也不會動到其他測試的草稿。
 * 會改首頁草稿並發布的測試取得 lockSiteSettings 鎖，結束時把首頁的公開版本與草稿還原成測試前的內容。
 */

/** 以草稿為基礎改幾個欄位，回傳完整 payload（儲存草稿須給整份） */
function draftWith(entry: ContentEntryState, changes: Record<string, unknown>): Record<string, unknown> {
  if (!isRecord(entry.draftPayload)) throw new Error(`${entry.kind} ${entry.id} 的草稿格式不符：${JSON.stringify(entry.draftPayload)}`)
  return { ...entry.draftPayload, ...changes }
}

/** 公開 API 的首頁精選服務（slug） */
async function featuredServiceSlugs(request: APIRequestContext): Promise<unknown[]> {
  const featured = readPath((await getJson(request, '/api/v1/public/site')).body, 'data.home.featuredServices')
  if (!Array.isArray(featured)) throw new Error(`公開 API 的首頁沒有 featuredServices：${JSON.stringify(featured)}`)
  return featured.map((service: unknown) => readPath(service, 'slug'))
}

test.describe('發布變更', () => {
  test('一次發布新服務、首頁精選與活動修改：預設全部勾選，首頁跟著服務一起發布；發布後官網全部更新', async ({
    page,
    db,
    request,
    unique,
    loginAs,
    supervisorRequest,
    lockSiteSettings,
  }) => {
    test.setTimeout(120_000)
    await lockSiteSettings()
    const home = await singletonEntry(db, 'HOME')
    if (home.publishedPayload === null) throw new Error('首頁尚未有公開版本（db:seed 應建立）')

    // 新服務（從未發布）
    const serviceName = unique.name('E2E 一鍵發布服務')
    const serviceSlug = unique.slug('publish-all-service')
    const service = await createEntry(supervisorRequest, db, 'SERVICE', {
      slug: serviceSlug,
      payload: { kind: 'SERVICE', name: serviceName, mark: '祈', tagline: 'E2E 一鍵發布測試用服務。' },
    })

    // 已公開的活動改了標題
    const eventSlug = unique.slug('publish-all-event')
    const oldTitle = unique.name('E2E 一鍵發布法會')
    const newTitle = unique.name('E2E 一鍵發布法會改期')
    const event = await createPublishedEvent(supervisorRequest, db, { title: oldTitle, slug: eventSlug, date: taipeiDate(12) })
    await saveDraft(supervisorRequest, db, event, draftWith(event, { title: newTitle }))

    try {
      // 首頁草稿只精選這個還沒上線的服務（草稿可以先引用未發布的內容）
      await saveDraft(supervisorRequest, db, home, draftWith(home, { featuredServiceIds: [service.id] }))
      expect((await fetchPublicPage(request, `/services/${serviceSlug}`)).status).toBe(404)

      await loginAs('SUPERVISOR')

      // 不篩選的真實清單（含其他測試的草稿）也列出這三項
      await page.goto('/admin/publish')
      await expect(page.getByRole('heading', { level: 1, name: '發布變更' })).toBeVisible()
      for (const title of ['首頁', serviceName, newTitle]) await expect(pendingChangeCard(page, title)).toBeVisible()

      // 之後只顯示本測試的三項
      await showOnlyPendingChanges(page, [service.id, event.id, home.id])
      await page.reload()
      await expect(pendingChangesLink(page, 3)).toBeVisible()
      await expect(page.getByRole('main').getByText(/共 3 項修改還沒發布到官網/)).toBeVisible()
      for (const group of ['首頁', '法會活動', '服務介紹']) {
        await expect(page.getByRole('heading', { level: 2, name: new RegExp(`^${group}\\s*1 項$`) })).toBeVisible()
      }

      const homeCard = pendingChangeCard(page, '首頁')
      const serviceCard = pendingChangeCard(page, serviceName)
      const eventCard = pendingChangeCard(page, newTitle)
      await expect(serviceCard).toContainText('新增（還沒上線過）')
      await expect(eventCard).toContainText('改了：標題')
      await expect(homeCard).toContainText('改了：精選服務')

      // 檢查完成後三項都勾選；首頁會和服務一起發布
      await expect(publishBarStatus(page)).toHaveText('已勾選 3 項')
      for (const title of ['首頁', serviceName, newTitle]) {
        await expect(pendingChangeCheckbox(page, title)).toBeChecked()
        await expect(pendingChangeCheckbox(page, title)).toBeEnabled()
      }
      await expect(homeCard).toContainText(`會和「${serviceName}」一起發布`)
      await expect(page.getByRole('button', { name: '發布勾選的 3 項' })).toBeEnabled()

      // 取消勾選服務：首頁引用了還沒上線的服務，改為不能發布並寫出原因
      const homeCheckbox = pendingChangeCheckbox(page, '首頁')
      await pendingChangeCheckbox(page, serviceName).uncheck()
      await expect(homeCheckbox).not.toBeChecked()
      await expect(homeCheckbox).toBeDisabled()
      await expect(homeCard).toContainText('還不能發布，需要先處理：')
      await expect(homeCard).toContainText(`引用了還沒上線的服務「${serviceName}」，它這次沒有勾選`)
      await expect(publishBarStatus(page)).toHaveText('已勾選 1 項，另有 1 項需要先處理')
      await expect(page.getByRole('button', { name: '發布勾選的 1 項' })).toBeEnabled()

      // 重新勾選服務：首頁恢復勾選
      await pendingChangeCheckbox(page, serviceName).check()
      await expect(homeCheckbox).toBeChecked()
      await expect(homeCheckbox).toBeEnabled()
      await expect(homeCard).toContainText(`會和「${serviceName}」一起發布`)
      await expect(publishBarStatus(page)).toHaveText('已勾選 3 項')

      // 發布：先發布活動與服務，再發布首頁（服務還沒上線時首頁的發布會被後端擋下，三項都成功即代表順序正確）
      await page.getByRole('button', { name: '發布勾選的 3 項' }).click()
      await expect(page.getByRole('heading', { level: 2, name: '發布結果：成功 3 項・失敗 0 項' })).toBeVisible({ timeout: 30_000 })
      await expect(page.getByRole('main').getByText('勾選的項目都已發布完成。')).toBeVisible()
      // 清單清空，頂列改為「全部已發布」
      await expect(page.getByRole('main').getByText('全部已發布', { exact: true })).toBeVisible()
      await expect(allPublishedLink(page)).toBeVisible()
      await expect(pendingChangesLink(page)).toHaveCount(0)

      // DB：三項都有新的公開版本
      expect((await readEntry(db, service.id)).publishedRevisionId).not.toBeNull()
      expect(readPath((await readEntry(db, event.id)).publishedPayload, 'title')).toBe(newTitle)
      expect(readPath((await singletonEntry(db, 'HOME')).publishedPayload, 'featuredServiceIds')).toEqual([service.id])

      // 匿名官網（SSR）：新服務上線、首頁只精選它、活動改名
      const servicePage = await fetchPublicPage(request, `/services/${serviceSlug}`)
      expect(servicePage.status).toBe(200)
      expect(servicePage.body).toContain(serviceName)
      expect(await featuredServiceSlugs(request)).toEqual([serviceSlug])
      const homePage = await fetchPublicPage(request, '/')
      expect(homePage.status).toBe(200)
      expect(homePage.body).toContain(serviceName)
      const eventPage = await fetchPublicPage(request, `/events/${eventSlug}`)
      expect(eventPage.status).toBe(200)
      expect(eventPage.body).toContain(newTitle)
      expect(eventPage.body).not.toContain(oldTitle)
    } finally {
      // 首頁還原：公開版本寫回測試前的內容，再把草稿寫回測試前的草稿
      await restorePublishedPayload(supervisorRequest, db, home, home.publishedPayload)
      await saveDraft(supervisorRequest, db, home, home.draftPayload)
    }
  })

  test('檢查沒通過的項目不能勾選並寫出原因與「去補上」；發布時略過它，其他項目照常發布', async ({
    page,
    db,
    request,
    unique,
    loginAs,
    supervisorRequest,
  }) => {
    const readyTitle = unique.name('E2E 可發布法會')
    const readySlug = unique.slug('publish-all-ready')
    const ready = await createEventDraft(supervisorRequest, db, { title: readyTitle, slug: readySlug, date: taipeiDate(13) })
    // 缺摘要與活動說明：草稿可以儲存，發布前檢查不通過
    const blockedTitle = unique.name('E2E 缺摘要法會')
    const blockedSlug = unique.slug('publish-all-blocked')
    const blocked = await createEntry(supervisorRequest, db, 'EVENT', {
      slug: blockedSlug,
      payload: { ...eventPayload({ title: blockedTitle, slug: blockedSlug, date: taipeiDate(13) }), summary: '', description: null },
    })

    await loginAs('SUPERVISOR')
    await showOnlyPendingChanges(page, [ready.id, blocked.id])
    await page.goto('/admin/publish')
    await expect(pendingChangesLink(page, 2)).toBeVisible()

    const blockedCard = pendingChangeCard(page, blockedTitle)
    const readyCard = pendingChangeCard(page, readyTitle)
    await expect(readyCard).toContainText('新增（還沒上線過）')
    await expect(readyCard).toContainText('檢查通過，可以發布。')
    await expect(blockedCard).toContainText('還不能發布，需要先處理：')
    await expect(blockedCard).toContainText('請填寫摘要')
    await expect(blockedCard).toContainText('請填寫活動說明')
    const fix = blockedCard.getByRole('link', { name: nameContaining('去補上', blockedTitle) })
    await expect(fix).toHaveAttribute('href', `/admin/content/events/${blocked.id}`)

    // 有問題的項目不勾選、不能勾選；其他項目照常勾選
    await expect(pendingChangeCheckbox(page, blockedTitle)).not.toBeChecked()
    await expect(pendingChangeCheckbox(page, blockedTitle)).toBeDisabled()
    await expect(pendingChangeCheckbox(page, readyTitle)).toBeChecked()
    await expect(publishBarStatus(page)).toHaveText('已勾選 1 項，另有 1 項需要先處理')

    await page.getByRole('button', { name: '發布勾選的 1 項' }).click()
    await expect(page.getByRole('heading', { level: 2, name: '發布結果：成功 1 項・失敗 0 項' })).toBeVisible({ timeout: 30_000 })
    // 發布成功的從清單消失；有問題的留著，頂列剩 1 項
    await expect(readyCard).toHaveCount(0)
    await expect(blockedCard).toBeVisible()
    await expect(pendingChangeCheckbox(page, blockedTitle)).toBeDisabled()
    await expect(pendingChangesLink(page, 1)).toBeVisible()

    expect((await readEntry(db, ready.id)).publishedRevisionId).not.toBeNull()
    expect((await readEntry(db, blocked.id)).publishedRevisionId).toBeNull()
    const readyPage = await fetchPublicPage(request, `/events/${readySlug}`)
    expect(readyPage.status).toBe(200)
    expect(readyPage.body).toContain(readyTitle)
    expect((await fetchPublicPage(request, `/events/${blockedSlug}`)).status).toBe(404)

    // 「去補上」到該活動的編輯頁
    await fix.click()
    await expect(page).toHaveURL(new RegExp(`/admin/content/events/${blocked.id}$`))
    await expect(contentField(page, '摘要')).toHaveValue('')
  })

  test('舊網址 /admin/review 轉到發布變更、選單「待發布」可進入；舊的一般管理員只能查看不能發布', async ({
    page,
    db,
    unique,
    loginAs,
    createAdmin,
    openSession,
    supervisorRequest,
  }) => {
    const title = unique.name('E2E 待發布法會')
    const draft = await createEventDraft(supervisorRequest, db, { title, slug: unique.slug('publish-all-view'), date: taipeiDate(14) })

    await loginAs('SUPERVISOR')
    await showOnlyPendingChanges(page, [draft.id])
    await page.goto('/admin/review')
    await expect(page).toHaveURL(/\/admin\/publish(?:[?#]|$)/)
    await expect(page.getByRole('heading', { level: 1, name: '發布變更' })).toBeVisible()
    await expect(pendingChangeCheckbox(page, title)).toBeChecked()

    // 選單「網站內容」最後一項「待發布」
    await page.goto('/admin/content/events')
    await (await adminNav(page)).getByRole('link', { name: '待發布', exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/publish(?:[?#]|$)/)
    await expect(pendingChangeCard(page, title)).toBeVisible()

    // 舊的一般管理員（ADMIN）：看得到清單，但沒有勾選框，發布按鈕停用
    const legacyPage = await openSession(credentialsOf(await createAdmin({ role: 'ADMIN' })))
    await showOnlyPendingChanges(legacyPage, [draft.id])
    await legacyPage.goto('/admin/publish')
    await expect(legacyPage.getByText('這個帳號沒有發布權限：可以查看還沒發布的修改，但不能發布。')).toBeVisible()
    await expect(pendingChangeCard(legacyPage, title)).toBeVisible()
    await expect(pendingChangesLink(legacyPage, 1)).toBeVisible()
    await expect(legacyPage.getByRole('main').getByRole('checkbox')).toHaveCount(0)
    await expect(legacyPage.getByRole('button', { name: '發布勾選的項目' })).toBeDisabled()
    expect((await readEntry(db, draft.id)).publishedRevisionId).toBeNull()
  })
})
