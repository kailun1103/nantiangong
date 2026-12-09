import { contentField, expectSaved, followLink, publishFromEditor } from '../support/admin-ui.ts'
import { taipeiDate } from '../support/booking.ts'
import { createPublishedEvent, findEntryBySlug } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { fetchPublicPage, sitemapPaths } from '../support/public-site.ts'

/*
 * E01：新活動經草稿、預覽、發布後出現在列表、詳細、首頁及 sitemap；日期已過的活動歸入「已結束」。
 * 新增頁（ContentNewPage）只有標題與網址代稱，按「建立草稿」後到編輯頁補日期、地點、摘要與活動說明
 * （EventForm；發布檢查要求這些欄位）。
 */

test.describe('法會活動', () => {
  test('主管新增活動：發布前官網看不到，預覽後發布，出現在列表、詳細、首頁與 sitemap', async ({ page, db, request, unique, loginAs }) => {
    await loginAs('SUPERVISOR')
    const title = unique.name('E2E 新春祈福法會')
    const slug = unique.slug('new-event')
    const eventPath = `/events/${slug}`

    // 新增頁只有標題與網址代稱，建立草稿後在編輯頁補齊
    await page.goto('/admin/content/events/new')
    await contentField(page, '標題').fill(title)
    await contentField(page, '網址代稱').fill(slug)
    await page.getByRole('button', { name: '建立草稿' }).click()
    await expect(page).toHaveURL(/\/admin\/content\/events\/[0-9a-f-]{36}$/)
    const entry = await findEntryBySlug(db, 'EVENT', slug)
    expect(entry?.publishedRevisionId).toBeNull()

    // 明天：首頁「近期法會」依日期由近到遠，避免被其他測試的活動擠出
    await contentField(page, '日期').fill(taipeiDate(1))
    await contentField(page, '地點').fill('南天宮正殿')
    await contentField(page, '摘要').fill('E2E 新增活動流程')
    await page.getByRole('textbox', { name: /^活動說明/ }).click()
    await page.keyboard.type('E2E 新增活動的說明文字。')
    await expectSaved(page)

    // 草稿不公開
    expect((await fetchPublicPage(request, eventPath)).status).toBe(404)
    expect(await sitemapPaths(request)).not.toContain(eventPath)

    const preview = await followLink(page, page.getByRole('link', { name: /預覽草稿/ }))
    await expect(preview.getByRole('heading', { level: 1, name: title })).toBeVisible()
    if (preview !== page) await preview.close()
    else await page.goBack()

    await publishFromEditor(page)
    await expect.poll(async () => (await findEntryBySlug(db, 'EVENT', slug))?.publishedRevisionId).not.toBeNull()

    const detail = await fetchPublicPage(request, eventPath)
    expect(detail.status).toBe(200)
    expect(detail.title).toContain(title)
    expect(detail.body).toContain(title)
    expect(await sitemapPaths(request)).toContain(eventPath)

    await page.goto('/events')
    await expect(page.getByRole('region', { name: '即將舉行' }).getByText(title)).toBeVisible()
    await page.goto('/')
    await expect(page.getByText(title).first()).toBeVisible()
  })

  test('日期已過的已發布活動歸入「已結束」，詳細頁仍可瀏覽', async ({ page, db, request, unique, supervisorRequest }) => {
    const title = unique.name('E2E 已結束法會')
    const slug = unique.slug('past-event')
    await createPublishedEvent(supervisorRequest, db, { title, slug, date: taipeiDate(-3) })

    await page.goto('/events')
    await expect(page.getByRole('region', { name: '已結束' }).getByText(title)).toBeVisible()
    await expect(page.getByRole('region', { name: '即將舉行' }).getByText(title)).toHaveCount(0)
    expect((await fetchPublicPage(request, `/events/${slug}`)).status).toBe(200)
  })
})
