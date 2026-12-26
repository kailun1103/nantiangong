import { randomInt } from 'node:crypto'
import { contentField, expectSaved, publishFromEditor } from '../support/admin-ui.ts'
import { restorePublishedPayload, singletonEntry } from '../support/content.ts'
import { getE2EEnvironment } from '../support/env.ts'
import { expect, test } from '../support/fixtures.ts'
import { canonicalHref, fetchPublicPage, jsonLdBlocks, metaContent } from '../support/public-site.ts'

/*
 * 網站資訊（SITE_SETTINGS）：
 *   W02：草稿不影響公開資訊；SSR head、canonical、OG 由已發布資料產生。
 *   H02：發布新電話後 Header、Footer、首頁、聯絡頁、地圖與結構化資料一併更新，沒有硬編碼舊值。
 *   W01：更新 LINE 網址後每個 LINE 連結同步；更新地址後地圖連結與 JSON-LD 一致。
 * 改的是全站設定：取得 lockSiteSettings 鎖（兩個 project 依序執行），結束時把公開內容還原成測試前的版本。
 * 欄位名稱依 content-ui 回覆：顯示電話、撥號電話、官方 LINE 網址、地址（路街門牌）。
 */

test.setTimeout(180_000)

/** 取出第一個 <tag>…</tag> 區段 */
function section(html: string, tag: 'header' | 'footer'): string {
  return new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`, 'i').exec(html)?.[0] ?? ''
}

test('網站資訊：草稿不影響官網；發布後頁首、頁尾、聯絡頁、LINE 連結、地圖與 JSON-LD 一併更新', async ({
  page,
  db,
  request,
  loginAs,
  openSession,
  supervisorRequest,
  lockSiteSettings,
}) => {
  await lockSiteSettings()
  const original = await singletonEntry(db, 'SITE_SETTINGS')
  if (original.publishedPayload === null) throw new Error('網站設定尚未有公開版本（db:seed 應建立）')

  const digits = String(randomInt(1_000_000, 10_000_000))
  const phoneDisplay = `02-2${digits.slice(0, 3)}-${digits.slice(3)}`
  const phoneDial = `022${digits}`
  const lineUrl = `https://line.me/R/ti/p/@e2e${digits}`
  const street = `測試路${randomInt(1, 999)}號`

  try {
    await loginAs('SUPERVISOR')
    const visitor = await openSession()
    await visitor.goto('/contact')
    // 聯絡頁內文、頁首、頁尾與固定按鈕的 LINE 連結；手機版內文的按鈕隱藏，但仍在頁面上
    const lineLinks = visitor.locator('a[href*="line.me"], a[href*="lin.ee"]')
    expect(await lineLinks.count()).toBeGreaterThan(0)
    await expect(visitor.locator(`a[href="${lineUrl}"]`)).toHaveCount(0)

    await page.goto('/admin/content/site-settings')
    await contentField(page, '顯示電話').fill(phoneDisplay)
    await contentField(page, '撥號電話').fill(phoneDial)
    await contentField(page, '官方 LINE 網址').fill(lineUrl)
    await contentField(page, '地址（路街門牌）').fill(street)
    // 地圖與導航連結以「地圖查詢文字」搜尋（發布檢查要求必填），改地址時一併更新
    await contentField(page, '地圖查詢文字').fill(`南天宮 ${street}`)
    await expectSaved(page)

    // W02：草稿不影響公開資訊
    const draftHome = await fetchPublicPage(request, '/')
    expect(draftHome.html).not.toContain(phoneDisplay)
    expect(draftHome.html).not.toContain(lineUrl)

    await publishFromEditor(page)
    await expect.poll(async () => JSON.stringify((await singletonEntry(db, 'SITE_SETTINGS')).publishedPayload)).toContain(lineUrl)

    // H02：每個公開頁的伺服器輸出都帶新資料
    for (const pathname of ['/', '/contact', '/about', '/services']) {
      const result = await fetchPublicPage(request, pathname)
      expect(result.status, pathname).toBe(200)
      expect(section(result.html, 'header'), `${pathname} 頁首`).toContain(lineUrl)
      const footer = section(result.html, 'footer')
      expect(footer, `${pathname} 頁尾`).toContain(phoneDisplay)
      expect(footer, `${pathname} 頁尾`).toMatch(new RegExp(`href="tel:[^"]*${digits}`))
      expect(footer, `${pathname} 頁尾`).toContain(street)
    }

    const contact = await fetchPublicPage(request, '/contact')
    expect(contact.body).toContain(phoneDisplay)
    // W01：地圖連結含新的地圖查詢文字（含新地址）
    const mapLinks = [...contact.html.matchAll(/href="([^"]*(?:google\.[^"]*maps|maps\.google|goo\.gl\/maps)[^"]*)"/gi)].map((match) => match[1] ?? '')
    expect(mapLinks.length).toBeGreaterThan(0)
    expect(mapLinks.some((href) => decodeURIComponent(href.replace(/\+/g, ' ')).includes(street))).toBe(true)

    // W01：結構化資料與新電話、地址一致
    const blocks = JSON.stringify(jsonLdBlocks(contact.html))
    expect(blocks).toContain(street)
    expect(blocks).toContain(digits)

    // W02：canonical 與 OG 由公開設定產生（APP_ORIGIN）
    const origin = getE2EEnvironment().appOrigin
    expect(canonicalHref(contact.html)).toBe(`${origin}/contact`)
    const ogUrl = metaContent(contact.html, 'og:url')
    if (ogUrl !== undefined) expect(ogUrl).toBe(`${origin}/contact`)

    // W01：畫面上的 LINE 連結全部換成新網址，沒有留下舊的
    await visitor.goto('/contact')
    await expect(visitor.locator(`main a[href="${lineUrl}"]`)).toBeAttached()
    const hrefs = await lineLinks.evaluateAll((links) => links.map((link) => link.getAttribute('href')))
    expect(new Set(hrefs)).toEqual(new Set([lineUrl]))
  } finally {
    await restorePublishedPayload(supervisorRequest, db, original, original.publishedPayload)
  }
  const restored = await singletonEntry(db, 'SITE_SETTINGS')
  expect(JSON.stringify(restored.publishedPayload)).not.toContain(lineUrl)
})
