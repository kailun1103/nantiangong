import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { isRecord, readNumber, readString } from '../support/api.ts'
import { findEntryBySlug, publishEntry, restorePublishedPayload, saveDraft, type ContentEntryState } from '../support/content.ts'
import type { E2EDatabase } from '../support/db.ts'
import { expect, test as base } from '../support/fixtures.ts'
import { createTestImage, parseMediaUrl, uploadMediaViaApi, waitForMediaReady } from '../support/media.ts'
import type { UniqueFactory } from '../support/unique.ts'

/*
 * 官網「關於本宮」（/about）的神明照片懸浮視窗：
 *   - 有照片的神明，照片是按鈕 button[data-deity-trigger="<slug>"]，名稱「放大檢視<神明名>照片」；
 *     沒有照片的神明只顯示「照片待提供」佔位圖，不可點。
 *   - 點照片開啟原生 <dialog>（role=dialog，名稱＝神明名稱）：完整大照片、名稱、完整介紹；主祀另顯示奉祀尊數與祖廟。
 *   - 只在同一區（主祀／陪祀／護法）「有照片的神明」之間循環切換：「上一位…」「下一位…」按鈕、←／→、手機左右滑；
 *     計數「n / 總數」；該區只有一位有照片時不顯示切換按鈕與計數。
 *   - 關閉：「關閉」鈕、Esc、點視窗外暗色背景；關閉後焦點回到當初點的照片按鈕，頁面捲動位置不變。
 * 桌面案例只在桌面 project（desktop-chromium、desktop-webkit，改成 1280×900）執行，手機案例只在手機 project
 * （mobile-chromium 390×844、mobile-webkit 393×659，都是 isMobile、hasTouch）執行；手機滑動只在 Chromium 執行（見該 describe）。
 *
 * 共用資料：db:seed 建立的 14 位神明（apps/api/prisma/seed-data/original-content.ts 的 ORIGINAL_DEITIES）
 * 都已發布、沒有照片，公開版本也沒有介紹（待審介紹只在草稿）。
 * 每個測試開始前（deityPhotos fixture）以主管 API 替主祀文衡聖帝與陪祀清水祖師、東嶽大帝、地藏王菩薩
 * 上傳測試圖片（執行時以 sharp 產生）、設定照片與兩段介紹並發布；陪祀三奶夫人維持沒有照片。
 * 改的是既有的公開內容：先取得 lockDeities 鎖（兩個 project 依序執行），測試結束時逐筆還原——
 * 草稿寫回測試前的公開內容並發布，再把草稿寫回測試前的草稿（seed 的草稿另含待審介紹，與公開版本不同）。
 * 上傳的測試圖片留在媒體庫（還原後不再被引用），與其他媒體測試相同。
 */

/** 主祀（該區只有一位） */
const MAIN_SLUG = 'wenheng'
/** 要設定照片的陪祀；官網依 sortOrder 排列（seed：清水祖師、東嶽大帝、地藏王菩薩） */
const COMPANION_SLUGS = ['qingshui', 'dongyue', 'dizang'] as const
/** 維持沒有照片的陪祀 */
const NO_PHOTO_SLUG = 'sannai'

const MAX_TABS = 80
const SWIPE_STEPS = 8
const CHINESE_DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

interface PhotoDeity {
  slug: string
  name: string
  mediaId: string
  /** 照片的替代文字（視窗內大圖的 alt） */
  alt: string
  /** 介紹的兩段文字；視窗內須完整顯示 */
  paragraphs: readonly [string, string]
}

interface MainPhotoDeity extends PhotoDeity {
  statueCount: number
  ancestralTemple: string
}

interface DeityPhotos {
  main: MainPhotoDeity
  /** 有照片的陪祀，依官網順序 */
  companions: readonly [PhotoDeity, PhotoDeity, PhotoDeity]
  /** 沒有照片的陪祀 */
  withoutPhoto: { slug: string; name: string }
}

interface SeededDeity {
  entry: ContentEntryState
  /** 測試前的公開內容 */
  published: Record<string, unknown>
  name: string
}

// ── 測試資料：設定照片並發布、測完還原 ─────────────────────

async function seededDeity(db: E2EDatabase, slug: string, category: 'MAIN' | 'COMPANION'): Promise<SeededDeity> {
  const entry = await findEntryBySlug(db, 'DEITY', slug)
  if (!entry || entry.archived || !isRecord(entry.publishedPayload)) {
    throw new Error(`神明 ${slug} 沒有公開版本（db:seed 應建立 ORIGINAL_DEITIES）`)
  }
  const published = entry.publishedPayload
  if (published.category !== category) {
    throw new Error(`神明 ${slug} 的分類應為 ${category}，實際為 ${JSON.stringify(published.category)}`)
  }
  return { entry, published, name: readString(published, 'name') }
}

function richText(paragraphs: readonly string[]): Record<string, unknown> {
  return { type: 'doc', content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) }
}

/** 上傳內容唯一的直式測試圖片並等待處理完成，回傳 media id */
async function uploadPhoto(request: APIRequestContext, db: E2EDatabase, unique: UniqueFactory, slug: string): Promise<string> {
  const image = await createTestImage({ baseName: unique.slug(`deity-${slug}`), width: 900, height: 1200 })
  const mediaId = await uploadMediaViaApi(request, image)
  await waitForMediaReady(db, mediaId)
  return mediaId
}

/** 每位神明還原成測試前的公開內容與草稿；個別失敗不中斷其他神明的還原 */
async function restoreDeities(request: APIRequestContext, db: E2EDatabase, entries: readonly ContentEntryState[]): Promise<void> {
  const failures: unknown[] = []
  for (const entry of entries) {
    try {
      await restorePublishedPayload(request, db, entry, entry.publishedPayload)
      await saveDraft(request, db, entry, entry.draftPayload)
    } catch (error) {
      failures.push(error)
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, `還原 ${failures.length} 位神明的內容失敗`)
}

const test = base.extend<{ deityPhotos: DeityPhotos }>({
  deityPhotos: async ({ db, unique, supervisorRequest, lockDeities }, use) => {
    await lockDeities()
    const main = await seededDeity(db, MAIN_SLUG, 'MAIN')
    const companions = await Promise.all(COMPANION_SLUGS.map((slug) => seededDeity(db, slug, 'COMPANION')))
    const withoutPhoto = await seededDeity(db, NO_PHOTO_SLUG, 'COMPANION')
    const targets = [main, ...companions]

    const changed: ContentEntryState[] = []
    try {
      // 先平行上傳並等待處理完成，再逐筆設定照片與介紹後發布
      const mediaIds = await Promise.all(targets.map(({ entry }) => uploadPhoto(supervisorRequest, db, unique, entry.slug ?? entry.id)))
      const prepared: Array<PhotoDeity & { sortOrder: number }> = []
      for (const [index, { entry, published, name }] of targets.entries()) {
        const mediaId = mediaIds[index]
        if (mediaId === undefined) throw new Error(`缺少 ${name} 的測試圖片`)
        const slug = entry.slug ?? entry.id
        const alt = `E2E ${name}照片 ${unique.suffix}`
        const paragraphs = [`${name}的 E2E 測試介紹第一段（${unique.suffix}）。`, `第二段是介紹結尾 ${slug}-${unique.suffix}，視窗內須完整顯示。`] as const
        changed.push(entry)
        await saveDraft(supervisorRequest, db, entry, {
          ...published,
          image: { mediaId, alt, focalX: 0.5, focalY: 0.5 },
          description: richText(paragraphs),
        })
        await publishEntry(supervisorRequest, db, entry)
        prepared.push({ slug, name, mediaId, alt, paragraphs, sortOrder: readNumber(published, 'sortOrder') })
      }

      const [mainPhoto, ...companionPhotos] = prepared
      // 官網排序：sortOrder，相同時依 slug
      companionPhotos.sort((a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug))
      const [first, second, third] = companionPhotos
      if (!mainPhoto || !first || !second || !third) throw new Error('準備神明照片時數量不符')
      const ancestralTemple = readString(main.published, 'ancestralTemple')
      if (ancestralTemple.trim() === '') throw new Error('主祀神明沒有祖廟（db:seed 應設定）')

      await use({
        main: { ...mainPhoto, statueCount: readNumber(main.published, 'statueCount'), ancestralTemple },
        companions: [first, second, third],
        withoutPhoto: { slug: withoutPhoto.entry.slug ?? withoutPhoto.entry.id, name: withoutPhoto.name },
      })
    } finally {
      await restoreDeities(supervisorRequest, db, changed)
    }
  },
})

// 含上傳、等待媒體處理、等另一個 project 釋放 lockDeities 鎖與測完還原的時間
test.setTimeout(180_000)

/*
 * 顯示真實捲軸（Playwright 無頭模式預設加 --hide-scrollbars）：開啟視窗時頁面以 scrollbar-gutter: stable 保留捲軸寬度，
 * 隱藏捲軸時捲軸寬 0、保留的寬度卻仍是 15px，背後版面會變窄重排，關閉後捲動位置差 1–2px（實際瀏覽器不會發生）。
 * 改成和 Windows 桌面瀏覽器相同的一般捲軸，驗證的才是使用者實際看到的「背後版面不跳動、捲動位置不變」。
 */
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

// ── 頁面操作與斷言 ────────────────────────────────────────

function deityTrigger(page: Page, slug: string): Locator {
  return page.locator(`button[data-deity-trigger="${slug}"]`)
}

function deityDialog(page: Page, name: string): Locator {
  return page.getByRole('dialog', { name, exact: true })
}

/** 目前開著的視窗（不論顯示哪一位神明）；關閉的 <dialog> 不在無障礙樹中 */
function anyDialog(page: Page): Locator {
  return page.getByRole('dialog')
}

function dialogPhoto(dialog: Locator, deity: PhotoDeity): Locator {
  return dialog.getByRole('img', { name: deity.alt, exact: true }).first()
}

/**
 * 開啟 /about，等官網完成 hydration 才操作：SSR 輸出的按鈕在 React 接手前按了沒有反應。
 * React 接手 DOM 節點時會掛上 __reactProps$… 屬性，以 probe 的照片按鈕判斷。
 */
async function openAboutPage(page: Page, probe: PhotoDeity): Promise<Locator> {
  await page.goto('/about')
  const trigger = deityTrigger(page, probe.slug)
  await expect(trigger).toBeAttached()
  await expect
    .poll(() => trigger.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps$'))), {
      message: '官網 /about 未完成 hydration',
    })
    .toBe(true)
  return trigger
}

/** 計數「n / 總數」（容許空白差異，前後不可緊接其他數字） */
function counterText(index: number, total: number): RegExp {
  return new RegExp(`(?<!\\d)${index}\\s*/\\s*${total}(?!\\d)`)
}

/** 奉祀尊數：「五尊」或「5 尊」 */
function statueText(count: number): RegExp {
  const chinese = CHINESE_DIGITS[count]
  return new RegExp(`(?:${count}${chinese ? `|${chinese}` : ''})\\s*尊`)
}

/** 圖片已實際載入，且目前使用的網址是該媒體的衍生圖 */
async function expectPhotoLoaded(img: Locator, mediaId: string): Promise<void> {
  await expect(img).toBeVisible()
  await expect
    .poll(() => img.evaluate((element) => (element as HTMLImageElement).complete && (element as HTMLImageElement).naturalWidth > 0), {
      message: '視窗內的大圖未載入',
    })
    .toBe(true)
  const currentSrc = await img.evaluate((element) => (element as HTMLImageElement).currentSrc)
  expect(parseMediaUrl(currentSrc)?.mediaId, `大圖網址 ${currentSrc}`).toBe(mediaId)
}

/** 視窗顯示該神明：名稱、完整介紹、已載入的大圖；給 position 時一併檢查計數 */
async function expectDeityDialog(page: Page, deity: PhotoDeity, position?: { index: number; total: number }): Promise<Locator> {
  const dialog = deityDialog(page, deity.name)
  await expect(dialog).toBeVisible()
  for (const paragraph of deity.paragraphs) await expect(dialog).toContainText(paragraph)
  if (position) await expect(dialog).toContainText(counterText(position.index, position.total))
  await expectPhotoLoaded(dialogPhoto(dialog, deity), deity.mediaId)
  return dialog
}

async function expectClosed(page: Page, trigger: Locator): Promise<void> {
  await expect(anyDialog(page)).toBeHidden()
  await expect(trigger).toBeFocused()
}

function scrollTop(page: Page): Promise<number> {
  return page.evaluate(() => window.scrollY)
}

/**
 * 視窗外暗色背景上的一點：優先取四個角落中點到 <dialog> 本身（::backdrop 或視窗留白）的位置，
 * 其次取不在按鈕、連結、圖片上的角落；都沒有時用左上角。
 */
function backdropPoint(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const dialog = document.querySelector('dialog[open]')
    const width = document.documentElement.clientWidth
    const height = document.documentElement.clientHeight
    const corners = [
      { x: 4, y: 4 },
      { x: width - 4, y: 4 },
      { x: 4, y: height - 4 },
      { x: width - 4, y: height - 4 },
    ]
    const hits = corners.map((point) => ({ point, element: document.elementFromPoint(point.x, point.y) }))
    const onDialog = hits.find(({ element }) => dialog !== null && element === dialog)
    const plain = hits.find(({ element }) => element !== null && element.closest('button, a, img, [role="img"]') === null)
    return (onDialog ?? plain)?.point ?? { x: 4, y: 4 }
  })
}

async function isFocused(target: Locator): Promise<boolean> {
  return target.evaluate((element) => element === document.activeElement)
}

/** 連續按 Tab 直到目標取得焦點 */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let count = 0; count < MAX_TABS; count++) {
    if (await isFocused(target)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`按 ${MAX_TABS} 次 Tab 仍無法聚焦目標元素`)
}

/**
 * 在 target 的水平中線上滑動（left：手指由右往左，即「下一位」）。
 * Playwright 沒有滑動 API；改以 CDP Input.dispatchTouchEvent 送出真實觸控輸入，
 * 瀏覽器會同時產生 touch* 與 pointerType=touch 的 pointer 事件，不依賴元件用哪一種事件實作。只適用 Chromium。
 */
async function swipe(page: Page, target: Locator, direction: 'left' | 'right'): Promise<void> {
  const box = await target.boundingBox()
  if (!box) throw new Error('找不到滑動目標的位置')
  const viewport = page.viewportSize() ?? { width: box.x + box.width, height: box.y + box.height }
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 10), max - 10)
  const y = clamp(box.y + box.height / 2, viewport.height)
  const right = clamp(box.x + box.width * 0.85, viewport.width)
  const left = clamp(box.x + box.width * 0.15, viewport.width)
  const [fromX, toX] = direction === 'left' ? [right, left] : [left, right]

  const session = await page.context().newCDPSession(page)
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: fromX, y }] })
    for (let step = 1; step <= SWIPE_STEPS; step++) {
      const x = fromX + ((toX - fromX) * step) / SWIPE_STEPS
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await session.detach()
  }
}

// ── 桌面 ─────────────────────────────────────────────────

test.describe('桌面（1280×900）', () => {
  test.skip(({ isMobile }) => isMobile, '桌面案例只在桌面 project 執行')
  test.use({ viewport: { width: 1280, height: 900 } })

  test('陪祀：點照片開啟大圖與完整介紹；上一位／下一位與方向鍵循環切換；沒有照片的不可點', async ({ page, deityPhotos }) => {
    const { main, companions, withoutPhoto } = deityPhotos
    const [first, second, third] = companions
    const trigger = await openAboutPage(page, first)

    // 只有設定照片的神明有照片按鈕
    const slugs = await page
      .locator('button[data-deity-trigger]')
      .evaluateAll((elements) => elements.map((element) => element.getAttribute('data-deity-trigger') ?? ''))
    expect([...new Set(slugs)].sort()).toEqual([main.slug, ...companions.map((deity) => deity.slug)].sort())

    // 沒有照片的神明：只有「照片待提供」佔位圖，沒有可點的按鈕
    const placeholderItem = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: withoutPhoto.name, exact: true }) })
    await expect(placeholderItem.getByRole('img', { name: /照片待提供/ })).toBeVisible()
    await expect(placeholderItem.getByRole('button')).toHaveCount(0)
    await expect(deityTrigger(page, withoutPhoto.slug)).toHaveCount(0)

    await expect(trigger).toHaveAccessibleName(`放大檢視${first.name}照片`)
    const thumbnail = await trigger.boundingBox()
    if (!thumbnail) throw new Error('找不到照片按鈕的位置')
    await trigger.click()
    const dialog = await expectDeityDialog(page, first, { index: 1, total: 3 })
    // 視窗內是放大的完整照片：比頁面上的縮圖大
    const large = await dialogPhoto(dialog, first).boundingBox()
    expect(large?.height ?? 0).toBeGreaterThan(thumbnail.height)

    // 下一位按鈕、→
    await anyDialog(page).getByRole('button', { name: /^下一位/ }).click()
    await expectDeityDialog(page, second, { index: 2, total: 3 })
    await page.keyboard.press('ArrowRight')
    await expectDeityDialog(page, third, { index: 3, total: 3 })

    // 最後一位再下一位：循環回第一位（只在陪祀之間切換，不會切到主祀或沒有照片的神明）
    await anyDialog(page).getByRole('button', { name: /^下一位/ }).click()
    await expectDeityDialog(page, first, { index: 1, total: 3 })

    // 第一位按 ←：循環到最後一位；上一位按鈕
    await page.keyboard.press('ArrowLeft')
    await expectDeityDialog(page, third, { index: 3, total: 3 })
    await anyDialog(page).getByRole('button', { name: /^上一位/ }).click()
    await expectDeityDialog(page, second, { index: 2, total: 3 })

    // 切換過後關閉：焦點回到當初點的照片按鈕（不是目前顯示的那位）
    await page.keyboard.press('Escape')
    await expectClosed(page, trigger)
  })

  test('關閉：Esc、點視窗外背景、關閉鈕都能關閉，點視窗內容不會關閉；焦點回到照片按鈕，捲動位置不變', async ({ page, deityPhotos }) => {
    const [, second] = deityPhotos.companions
    const trigger = await openAboutPage(page, second)
    await trigger.scrollIntoViewIfNeeded()
    const before = await scrollTop(page)
    // 照片在頁面中段：捲動位置被重設或跳動才看得出來
    expect(before).toBeGreaterThan(0)

    const expectScrollUnchanged = () =>
      expect.poll(async () => Math.abs((await scrollTop(page)) - before), { message: '關閉視窗後頁面捲動位置改變' }).toBeLessThanOrEqual(1)

    await test.step('Esc', async () => {
      await trigger.click()
      await expectDeityDialog(page, second, { index: 2, total: 3 })
      await page.keyboard.press('Escape')
      await expectClosed(page, trigger)
      await expectScrollUnchanged()
    })

    await test.step('點視窗外背景', async () => {
      await trigger.click()
      const dialog = await expectDeityDialog(page, second, { index: 2, total: 3 })
      // 點視窗內的介紹文字不會關閉
      await dialog.getByText(second.paragraphs[0]).click()
      await expect(dialog).toBeVisible()
      const point = await backdropPoint(page)
      await page.mouse.click(point.x, point.y)
      await expectClosed(page, trigger)
      await expectScrollUnchanged()
    })

    await test.step('關閉鈕', async () => {
      await trigger.click()
      const dialog = await expectDeityDialog(page, second, { index: 2, total: 3 })
      await dialog.getByRole('button', { name: '關閉', exact: true }).click()
      await expectClosed(page, trigger)
      await expectScrollUnchanged()
    })
  })

  test('主祀只有一位：沒有切換按鈕與計數，方向鍵不切換；顯示奉祀尊數與祖廟', async ({ page, deityPhotos }) => {
    const { main } = deityPhotos
    const trigger = await openAboutPage(page, main)
    await expect(trigger).toHaveAccessibleName(`放大檢視${main.name}照片`)

    await trigger.click()
    const dialog = await expectDeityDialog(page, main)
    await expect(dialog).toContainText(main.ancestralTemple)
    await expect(dialog).toContainText(statueText(main.statueCount))
    await expect(dialog.getByRole('button', { name: /^(上一位|下一位)/ })).toHaveCount(0)
    await expect(dialog).not.toContainText(/\d+\s*\/\s*\d+/)

    // 只有一位：方向鍵不會切到其他區的神明，也不會關閉
    await page.keyboard.press('ArrowRight')
    await expectDeityDialog(page, main)

    await dialog.getByRole('button', { name: '關閉', exact: true }).click()
    await expectClosed(page, trigger)
  })

  test('鍵盤：Tab 可聚焦照片按鈕、Enter 開啟且焦點進入視窗；視窗內按鈕可用鍵盤操作，Esc 關閉後焦點回到按鈕', async ({ page, deityPhotos }) => {
    const [first, second] = deityPhotos.companions
    const trigger = await openAboutPage(page, first)

    await tabTo(page, trigger)
    await page.keyboard.press('Enter')
    const dialog = await expectDeityDialog(page, first, { index: 1, total: 3 })
    expect(await dialog.evaluate((element) => element.contains(document.activeElement)), '開啟後焦點應在視窗內').toBe(true)

    await tabTo(page, dialog.getByRole('button', { name: /^下一位/ }))
    await page.keyboard.press('Enter')
    await expectDeityDialog(page, second, { index: 2, total: 3 })

    await page.keyboard.press('Escape')
    await expectClosed(page, trigger)
  })
})

// ── 手機 ─────────────────────────────────────────────────

test.describe('手機（390×844、觸控）', () => {
  test.skip(({ isMobile }) => !isMobile, '手機案例只在手機 project（mobile-chromium、mobile-webkit）執行')

  test('點一下開啟，完整照片不超出畫面；關閉鈕可用', async ({ page, deityPhotos }) => {
    const [first] = deityPhotos.companions
    const trigger = await openAboutPage(page, first)

    await trigger.tap()
    const dialog = await expectDeityDialog(page, first, { index: 1, total: 3 })
    const viewportWidth = page.viewportSize()?.width ?? 390
    await expect
      .poll(
        async () => {
          const box = await dialogPhoto(dialog, first).boundingBox()
          return box !== null && box.x >= -1 && box.x + box.width <= viewportWidth + 1
        },
        { message: '視窗內的大圖超出手機畫面寬度' },
      )
      .toBe(true)

    await dialog.getByRole('button', { name: '關閉', exact: true }).tap()
    await expect(anyDialog(page)).toBeHidden()
  })

  test.describe('滑動', () => {
    // 放在 describe 層級：在建立 deityPhotos（上傳照片、發布）之前就略過
    test.skip(
      ({ browserName }) => browserName === 'webkit',
      'Playwright 在 WebKit 只能送出觸控點擊（tap），沒有送出真實觸控滑動的方法（swipe 用的 CDP 只有 Chromium 有）；iPhone 上的滑動請依 docs/manual-test-checklist.md 用真機確認',
    )

    test('左滑下一位、右滑上一位', async ({ page, deityPhotos }) => {
      const [first, second] = deityPhotos.companions
      const trigger = await openAboutPage(page, first)

      await trigger.tap()
      const dialog = await expectDeityDialog(page, first, { index: 1, total: 3 })
      await swipe(page, dialogPhoto(dialog, first), 'left')
      const next = await expectDeityDialog(page, second, { index: 2, total: 3 })
      await swipe(page, dialogPhoto(next, second), 'right')
      await expectDeityDialog(page, first, { index: 1, total: 3 })

      // CDP 送出觸控滑動後，Chromium 模擬器會吞掉下一次 tap() 的 click（在頁面任何地方滑動或捲動後都一樣，與元件無關），改用 click()
      await anyDialog(page).getByRole('button', { name: '關閉', exact: true }).click()
      await expect(anyDialog(page)).toBeHidden()
    })
  })
})
