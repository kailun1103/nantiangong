import type { Browser, Locator, Page } from '@playwright/test'
import { readPath } from '../support/api.ts'
import { expectSaved, followLink, nameContaining, publishFromEditor } from '../support/admin-ui.ts'
import { restorePublishedPayload, singletonEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { createTestImage, parseMediaUrl, readMedia, uploadMediaViaApi, waitForMediaReady } from '../support/media.ts'

/*
 * H01：替換首頁主視覺、調整焦點與區塊順序後，預覽可見；發布後桌面與手機呈現一致。
 * 改的是全站單筆內容：取得 lockSiteSettings 鎖，結束時把首頁還原成測試前的公開版本。
 * 名稱依 content-ui 回覆：主視覺照片、上移／下移 <區塊名>（主視覺、宗旨與介紹、服務、近期活動、道長、聯絡）；
 * 官網區塊以 section[aria-labelledby] 判斷順序（apps/web/src/components/home/*）。
 */

test.setTimeout(180_000)

/** payload 區塊 type（HOME_SECTION_TYPES）→ 官網 section 的 aria-labelledby */
const SECTION_IDS: Record<string, string> = {
  hero: 'hero-title',
  intro: 'intro-title',
  services: 'home-services',
  events: 'home-events',
  priest: 'home-priest',
  contact: 'home-contact',
}

async function renderedSections(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll('main section[aria-labelledby]')].map((element) => element.getAttribute('aria-labelledby') ?? ''))
}

function heroImage(page: Page, mediaId: string): Locator {
  return page.locator(`section[aria-labelledby="hero-title"] img[src*="/media/${mediaId}/"], section[aria-labelledby="hero-title"] img[srcset*="/media/${mediaId}/"]`).first()
}

/** 以指定寬度開官網首頁，回傳區塊順序與主視覺焦點 */
async function inspectHome(browser: Browser, viewport: { width: number; height: number }, mobile: boolean, mediaId: string) {
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile })
  try {
    const page = await context.newPage()
    await page.goto('/')
    const img = heroImage(page, mediaId)
    await expect(img).toBeVisible()
    await expect.poll(async () => parseMediaUrl(await img.evaluate((element) => (element as HTMLImageElement).currentSrc))?.mediaId).toBe(mediaId)
    return {
      sections: await renderedSections(page),
      objectPosition: await img.evaluate((element) => getComputedStyle(element).objectPosition),
    }
  } finally {
    await context.close()
  }
}

test('首頁：換主視覺、調焦點與區塊順序，預覽可見；發布後桌面與手機一致', async ({
  page,
  browser,
  db,
  unique,
  loginAs,
  supervisorRequest,
  lockSiteSettings,
}) => {
  await lockSiteSettings()
  const original = await singletonEntry(db, 'HOME')
  if (original.publishedPayload === null) throw new Error('首頁尚未有公開版本（db:seed 應建立）')

  try {
    await loginAs('SUPERVISOR')
    const mediaId = await uploadMediaViaApi(page.context().request, await createTestImage({ baseName: unique.slug('hero'), width: 2400, height: 1350 }))
    await waitForMediaReady(db, mediaId)
    const mediaTitle = (await readMedia(db, mediaId)).title

    await page.goto('/admin/content/home')
    const hero = page.getByRole('group', { name: /主視覺照片/ })
    await hero.getByRole('button', { name: /選擇圖片|更換圖片/ }).click()
    const picker = page.getByRole('dialog', { name: /選擇圖片|調整顯示/ })
    await picker.getByLabel('搜尋').fill(mediaTitle)
    const name = nameContaining(mediaTitle)
    await picker.getByRole('option', { name }).or(picker.getByRole('radio', { name })).or(picker.getByRole('button', { name })).first().click()
    await picker.getByRole('button', { name: '下一步：調整顯示' }).click()
    await picker.getByLabel('水平焦點').fill('0.3')
    await picker.getByLabel('垂直焦點').fill('0.6')
    await picker.getByRole('button', { name: '使用這張圖片' }).click()
    await expect(picker).toBeHidden()
    await hero.getByLabel('替代文字').fill(`E2E 主視覺 ${unique.suffix}`)

    // 聯絡區塊上移一格
    await page.getByRole('button', { name: '上移 聯絡' }).click()
    await expectSaved(page)
    const draft = (await singletonEntry(db, 'HOME')).draftPayload
    const draftOrder = readPath(draft, 'sections')
    expect(draftOrder).not.toEqual(readPath(original.publishedPayload, 'sections'))

    // 預覽：新主視覺與新順序
    const preview = await followLink(page, page.getByRole('link', { name: /預覽草稿/ }))
    await expect(heroImage(preview, mediaId)).toBeVisible()
    if (preview !== page) await preview.close()
    else await page.goBack()

    await publishFromEditor(page)
    await expect.poll(async () => JSON.stringify((await singletonEntry(db, 'HOME')).publishedPayload)).toContain(mediaId)
    const published = (await singletonEntry(db, 'HOME')).publishedPayload
    const order = readPath(published, 'sections')
    if (!Array.isArray(order)) throw new Error(`首頁 payload 沒有 sections 陣列：${JSON.stringify(published)}`)
    // sections 為 [{ type, visible }]（HomeSectionDto）；隱藏的區塊不輸出
    const expectedIds = order
      .filter((section) => readPath(section, 'visible') !== false)
      .map((section) => SECTION_IDS[String(readPath(section, 'type'))] ?? '')
      .filter((id) => id !== '')
    expect(expectedIds.length).toBeGreaterThan(0)

    const desktop = await inspectHome(browser, { width: 1280, height: 800 }, false, mediaId)
    const mobile = await inspectHome(browser, { width: 390, height: 844 }, true, mediaId)
    for (const result of [desktop, mobile]) {
      // 實際輸出的區塊須依發布的順序（沒有資料的區塊可不輸出）
      expect(result.sections).toEqual(expectedIds.filter((id) => result.sections.includes(id)))
      expect(result.objectPosition).toBe('30% 60%')
    }
    expect(mobile.sections).toEqual(desktop.sections)
  } finally {
    await restorePublishedPayload(supervisorRequest, db, original, original.publishedPayload)
  }
})
