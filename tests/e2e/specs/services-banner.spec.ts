import type { Page } from '@playwright/test'
import { contentField, expectSaved, followLink, nameContaining, publishFromEditor } from '../support/admin-ui.ts'
import { restorePublishedPayload, singletonEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { createTestImage, readMedia, uploadMediaViaApi, waitForMediaReady } from '../support/media.ts'

/*
 * 服務項目頁的橫幅（網站資訊 → 服務項目頁橫幅）：沒有照片時是一般標題；選照片、填文字後預覽可見，發布後官網更新。
 * 兩種樣子都有「立即預約」。改的是全站設定：取得 lockSiteSettings 鎖，結束時還原成測試前的公開版本。
 */

test.setTimeout(180_000)

async function expectBooking(page: Page): Promise<void> {
  await page.getByRole('main').getByRole('link', { name: '立即預約' }).click()
  await expect(page).toHaveURL(/\/appointment$/)
}

test('服務項目頁橫幅：後台換照片與文字，發布後才出現在官網，立即預約連到線上預約', async ({
  page,
  db,
  unique,
  loginAs,
  openSession,
  supervisorRequest,
  lockSiteSettings,
}) => {
  await lockSiteSettings()
  const original = await singletonEntry(db, 'SITE_SETTINGS')
  if (original.publishedPayload === null) throw new Error('網站設定尚未有公開版本（db:seed 應建立）')
  const text = `E2E 橫幅說明 ${unique.suffix}`

  try {
    await loginAs('SUPERVISOR')
    const visitor = await openSession()
    await visitor.goto('/services')
    await expect(visitor.getByRole('heading', { level: 1, name: '服務項目' })).toBeVisible()
    await expect(visitor.locator('.page-banner')).toHaveCount(0)
    await expectBooking(visitor)

    const mediaId = await uploadMediaViaApi(page.context().request, await createTestImage({ baseName: unique.slug('banner'), width: 1200, height: 1800 }))
    await waitForMediaReady(db, mediaId)
    const title = (await readMedia(db, mediaId)).title

    await page.goto('/admin/content/site-settings')
    const field = page.getByRole('group', { name: /橫幅照片/ })
    await field.getByRole('button', { name: /選擇圖片|更換圖片/ }).click()
    const picker = page.getByRole('dialog', { name: /選擇圖片|調整顯示/ })
    await picker.getByLabel('搜尋').fill(title)
    const name = nameContaining(title)
    await picker.getByRole('option', { name }).or(picker.getByRole('radio', { name })).or(picker.getByRole('button', { name })).first().click()
    await picker.getByRole('button', { name: '下一步：調整顯示' }).click()
    await picker.getByLabel('垂直焦點').fill('0.2')
    await picker.getByRole('button', { name: '使用這張圖片' }).click()
    await expect(picker).toBeHidden()
    await field.getByLabel('替代文字').fill('E2E 橫幅照片')
    await contentField(page, '說明文字').fill(text)
    await expectSaved(page)

    // 只存草稿：預覽看得到，官網還是原本的樣子
    const preview = await followLink(page, page.getByRole('link', { name: /預覽草稿/ }))
    await expect(preview.locator(`.page-banner img[src*="${mediaId}"]`)).toBeVisible()
    await expect(preview.getByText(text)).toBeVisible()
    if (preview !== page) await preview.close()
    else await page.goBack()
    await visitor.goto('/services')
    await expect(visitor.locator('.page-banner')).toHaveCount(0)

    await publishFromEditor(page)
    await expect.poll(async () => JSON.stringify((await singletonEntry(db, 'SITE_SETTINGS')).publishedPayload)).toContain(mediaId)

    await visitor.goto('/services')
    const photo = visitor.locator(`.page-banner img[src*="${mediaId}"]`)
    await expect(photo).toBeVisible()
    expect(await photo.evaluate((image: HTMLImageElement) => image.decode().then(() => image.naturalWidth > 0 && getComputedStyle(image).objectPosition))).toBe('50% 20%')
    await expect(visitor.getByText(text)).toBeVisible()
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveCount(1)
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    await expectBooking(visitor)
  } finally {
    await restorePublishedPayload(supervisorRequest, db, original, original.publishedPayload)
  }
})
