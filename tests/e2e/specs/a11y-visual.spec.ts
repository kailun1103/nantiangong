import type { APIRequestContext, Locator, Page } from '@playwright/test'
import { isRecord } from '../support/api.ts'
import { taipeiDate } from '../support/booking.ts'
import {
  createEntry,
  createEventDraft,
  createPublishedEvent,
  eventPayload,
  findEntryBySlug,
  publishEntry,
  restorePublishedPayload,
  saveDraft,
  type ContentEntryState,
} from '../support/content.ts'
import type { E2EDatabase } from '../support/db.ts'
import { expect, test } from '../support/fixtures.ts'
import { createTestImage, uploadMediaViaApi, waitForMediaReady } from '../support/media.ts'
import type { UniqueFactory } from '../support/unique.ts'

/*
 * axe 檢查不到、要量實際畫面的無障礙項目（a11y.spec.ts 的補充）：
 * 1. 「照片待提供」佔位圖的文字對比（WCAG 1.4.3）：文字壓在有斜線花紋的漸層上，axe 算不出背景，只列為 incomplete。
 *    這裡用 getComputedStyle 取文字顏色（含祖先的 opacity）與佔位圖的底色、斜線顏色，
 *    以最不利的背景（斜線疊在底色上）計算對比，一般文字至少 4.5:1、大字至少 3:1。
 * 2. 手機版內容編輯頁，焦點不被固定列蓋住（WCAG 2.4.11）：390×844 依序按 Tab、再反向按 Shift+Tab 經過頁面上
 *    所有可聚焦的元素，以及點選一半被底部固定列蓋住的欄位；每個取得焦點的元素（含焦點外框 outline）都必須完整落在
 *    「手機頂列下緣」與「底部固定儲存列上緣」之間（比可視範圍還高的元素至少露出 24px）。
 *    修正見 apps/web/src/components/admin/content/ui/useBottomBarScrollPadding.ts 與 index.css 的後台 scroll-padding-top。
 * 3. 後台長文編輯區的工具列（sticky）：捲到長文中間時，第一排按鈕完全看得到，不被手機頂列蓋住；
 *    工具列黏住時從內文按 Shift+Tab 回到工具列，頁面不會白白跳一段（8px 以內）。
 * 4. 官網手機版（首頁、/services、/about）依序 Tab、再 Shift+Tab：焦點元素不被頁首、段落導覽等固定區塊蓋住
 *    （WebKit 預設 Tab 不停在連結，改用 focus() 依序聚焦，見 moveFocus）；
 *    同時確認 /about 段落導覽的錨點停點維持原本的位置（手機 8.5rem、桌面 10rem），每個連結都要真的捲過去。
 * 5. 神明照片放大視窗：大圖載入失敗時「照片暫時無法顯示」的文字對比。
 */

// ── 對比計算（WCAG 2.x 相對亮度） ─────────────────────────────

type Rgba = readonly [number, number, number, number]

/** 解析 getComputedStyle 的 rgb()／rgba()（Chromium 一律輸出逗號或空白分隔的十進位數值） */
function parseColor(text: string): Rgba {
  const match = /rgba?\(([^)]+)\)/.exec(text)
  if (!match?.[1]) throw new Error(`無法解析顏色：${text}`)
  const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number)
  const [r = 0, g = 0, b = 0, a = 1] = parts
  return [r, g, b, a]
}

/** 前景（含透明度）疊在不透明背景上的實際顏色 */
function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top[3]
  return [top[0] * a + bottom[0] * (1 - a), top[1] * a + bottom[1] * (1 - a), top[2] * a + bottom[2] * (1 - a), 1]
}

function luminance([r, g, b]: Rgba): number {
  const channel = (value: number) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrast(a: Rgba, b: Rgba): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (light + 0.05) / (dark + 0.05)
}

function hex([r, g, b]: Rgba): string {
  return `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`
}

interface PlaceholderText {
  /** 佔位圖的無障礙名稱（aria-label） */
  placeholder: string
  text: string
  color: string
  /** 文字到佔位圖之間（含兩端）所有元素 opacity 的乘積 */
  opacity: number
  fontSizePx: number
  fontWeight: number
  backgroundColor: string
  /** 佔位圖 background-image 漸層裡的所有顏色（斜線花紋） */
  gradientColors: string[]
}

/** 頁面上（或 root 選擇器範圍內）所有「照片待提供／照片暫時無法顯示」佔位圖裡看得到的文字與其樣式 */
function readPlaceholderTexts(page: Page, root = 'body'): Promise<PlaceholderText[]> {
  return page.evaluate((rootSelector) => {
    const results: PlaceholderText[] = []
    for (const placeholder of document.querySelector(rootSelector)?.querySelectorAll<HTMLElement>('.placeholder[role="img"]') ?? []) {
      const box = placeholder.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) continue
      const style = getComputedStyle(placeholder)
      const gradientColors = style.backgroundImage.match(/rgba?\([^)]+\)/g) ?? []
      const walker = document.createTreeWalker(placeholder, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent?.trim() ?? ''
        const element = node.parentElement
        if (!text || !element || element.getClientRects().length === 0) continue
        const textStyle = getComputedStyle(element)
        if (textStyle.visibility === 'hidden') continue
        let opacity = 1
        for (let current: HTMLElement | null = element; current; current = current.parentElement) {
          opacity *= Number(getComputedStyle(current).opacity)
          if (current === placeholder) break
        }
        results.push({
          placeholder: placeholder.getAttribute('aria-label') ?? '',
          text,
          color: textStyle.color,
          opacity,
          fontSizePx: Number.parseFloat(textStyle.fontSize),
          fontWeight: Number(textStyle.fontWeight),
          backgroundColor: style.backgroundColor,
          gradientColors,
        })
      }
    }
    return results
  }, root)
}

interface ContrastResult {
  label: string
  ratio: number
  required: number
  detail: string
}

/** 以最不利的背景計算對比：佔位圖底色，以及斜線花紋各顏色疊在底色上的結果，取最低值 */
function placeholderContrast(item: PlaceholderText): ContrastResult {
  const base = parseColor(item.backgroundColor)
  if (base[3] < 1) throw new Error(`佔位圖底色不是不透明色（${item.backgroundColor}），無法計算對比`)
  const backgrounds = [base, ...item.gradientColors.map((color) => over(parseColor(color), base))]
  const textColor = parseColor(item.color)
  const effective: Rgba = [textColor[0], textColor[1], textColor[2], textColor[3] * item.opacity]
  let worst = { ratio: Number.POSITIVE_INFINITY, background: base, foreground: base }
  for (const background of backgrounds) {
    const foreground = over(effective, background)
    const ratio = contrast(foreground, background)
    if (ratio < worst.ratio) worst = { ratio, background, foreground }
  }
  // WCAG 大字：18pt（24px）以上，或 14pt（約 18.66px）以上且粗體
  const large = item.fontSizePx >= 24 || (item.fontSizePx >= 18.66 && item.fontWeight >= 700)
  return {
    label: `${item.placeholder}「${item.text}」`,
    ratio: Math.round(worst.ratio * 100) / 100,
    required: large ? 3 : 4.5,
    detail: `文字 ${item.color}×opacity ${item.opacity} → ${hex(worst.foreground)}，背景 ${hex(worst.background)}，${item.fontSizePx}px／${item.fontWeight}`,
  }
}

async function expectPlaceholderTextReadable(page: Page, minimumTexts: number, root?: string): Promise<void> {
  const texts = await readPlaceholderTexts(page, root)
  expect(texts.length, '頁面上應有「照片待提供」佔位圖文字').toBeGreaterThanOrEqual(minimumTexts)
  const results = texts.map(placeholderContrast)
  await test.info().attach('placeholder-contrast.json', { body: JSON.stringify(results, null, 2), contentType: 'application/json' })
  const failing = results.filter((result) => result.ratio < result.required).map((result) => `${result.label} ${result.ratio}:1（需 ${result.required}:1；${result.detail}）`)
  expect(failing, '「照片待提供」佔位圖文字對比不足').toEqual([])
}

test.describe('「照片待提供」佔位圖文字對比', () => {
  test('首頁、關於本宮、沒有封面的活動詳細頁：佔位圖兩行字壓在斜線上仍有 4.5:1', async ({ page, db, unique, supervisorRequest, lockSiteSettings, lockDeities }) => {
    test.setTimeout(180_000)
    const title = unique.name('E2E 佔位圖對比活動')
    const slug = unique.slug('a11y-placeholder')
    await createPublishedEvent(supervisorRequest, db, { title, slug, date: taipeiDate(9) })

    await test.step('活動詳細頁（沒有封面）', async () => {
      await page.goto(`/events/${slug}`)
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
      await expect(page.getByRole('img', { name: /照片待提供/ }).first()).toBeVisible()
      await expectPlaceholderTextReadable(page, 2)
    })

    // 首頁與關於本宮的照片會被其他測試替換（homepage、deity-lightbox），取鎖確保看到的是 db:seed 的佔位圖
    await test.step('首頁', async () => {
      await lockSiteSettings()
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
      await expectPlaceholderTextReadable(page, 2)
    })

    await test.step('關於本宮', async () => {
      await lockDeities()
      await page.goto('/about')
      await expect(page.locator('#main-deity')).toBeVisible()
      await expectPlaceholderTextReadable(page, 2)
    })
  })
})

// ── 焦點不被固定列遮住 ───────────────────────────────────────

const MAX_TABS = 200

interface FocusSample {
  /** 焦點元素的簡短描述（標籤、名稱） */
  name: string
  /** 焦點在底部固定列裡（固定列本身的按鈕不會被自己蓋住） */
  insideBar: boolean
  /** 焦點在手機頂列裡，或本身、祖先是 fixed（跳至主要內容）：不隨頁面捲動，不在檢查範圍 */
  fixedLayer: boolean
  /** 焦點元素（含 outline 焦點外框）上下緣，視窗座標 */
  top: number
  bottom: number
  height: number
  /** 可視範圍：手機頂列下緣到底部固定列上緣 */
  visibleTop: number
  visibleBottom: number
}

/**
 * 等捲動停下來（瀏覽器的焦點捲動、程式的修正捲動或平滑捲動都結束）後，量焦點元素與頂列、底部固定列的位置。
 * 連續 5 個畫格捲動位置不變才算停下；最多等 3 秒。
 */
function sampleFocus(saveBar: Locator): Promise<FocusSample | null> {
  return saveBar.evaluate(async (bar) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    let last = -1
    let still = 0
    const deadline = performance.now() + 3000
    while (still < 5 && performance.now() < deadline) {
      await frame()
      const y = window.scrollY
      still = y === last ? still + 1 : 0
      last = y
    }

    const active = document.activeElement
    if (!(active instanceof HTMLElement) || active === document.body) return null
    // 手機頂列（sticky）；桌面寬度時隱藏
    const header = [...document.querySelectorAll<HTMLElement>('header')].find((element) => {
      const position = getComputedStyle(element).position
      return (position === 'sticky' || position === 'fixed') && element.offsetHeight > 0
    })
    let fixedLayer = header?.contains(active) ?? false
    for (let current: HTMLElement | null = active; current && !fixedLayer; current = current.parentElement) {
      fixedLayer = getComputedStyle(current).position === 'fixed'
    }

    const style = getComputedStyle(active)
    const ring = style.outlineStyle !== 'none' ? Number.parseFloat(style.outlineWidth) + Math.max(0, Number.parseFloat(style.outlineOffset)) : 0
    const rect = active.getBoundingClientRect()
    const labelledBy = active.getAttribute('aria-labelledby')
    const label =
      active.getAttribute('aria-label') ??
      (active.id ? document.querySelector(`label[for="${CSS.escape(active.id)}"]`)?.textContent : null) ??
      (labelledBy ? document.getElementById(labelledBy)?.textContent : null) ??
      active.textContent ??
      ''
    const type = active.getAttribute('type')
    return {
      name: `${active.tagName.toLowerCase()}${type ? `[type=${type}]` : ''}「${label.replace(/\s+/g, ' ').trim().slice(0, 40)}」`,
      insideBar: bar.contains(active),
      fixedLayer,
      top: rect.top - ring,
      bottom: rect.bottom + ring,
      height: rect.height + ring * 2,
      visibleTop: header ? header.getBoundingClientRect().bottom : 0,
      visibleBottom: bar.getClientRects().length > 0 ? bar.getBoundingClientRect().top : window.innerHeight,
    }
  })
}

/** 被頂列或底部固定列遮住（含焦點外框）的描述；沒有遮住回傳 null */
function obscuredReason(sample: FocusSample): string | null {
  if (sample.insideBar || sample.fixedLayer) return null
  const room = sample.visibleBottom - sample.visibleTop
  // 比可視範圍還高的元素（例如內容很長的長文編輯區）放不下，只要求露出至少 24px
  const hidden =
    sample.height > room
      ? Math.min(sample.bottom, sample.visibleBottom) - Math.max(sample.top, sample.visibleTop) < 24
      : sample.top < sample.visibleTop - 0.5 || sample.bottom > sample.visibleBottom + 0.5
  if (!hidden) return null
  return `${sample.name}：上緣 ${sample.top.toFixed(1)}、下緣 ${sample.bottom.toFixed(1)}，可視範圍 ${sample.visibleTop.toFixed(1)}～${sample.visibleBottom.toFixed(1)}`
}

/** 依序按 key（Tab 或 Shift+Tab），每一步量焦點位置，直到 stop 成立或達到上限 */
async function walkFocus(page: Page, saveBar: Locator, key: 'Tab' | 'Shift+Tab', stop: (sample: FocusSample) => boolean): Promise<FocusSample[]> {
  const samples: FocusSample[] = []
  for (let count = 0; count < MAX_TABS; count++) {
    await page.keyboard.press(key)
    const sample = await sampleFocus(saveBar)
    if (!sample) continue
    samples.push(sample)
    if (stop(sample)) return samples
  }
  throw new Error(`按 ${MAX_TABS} 次 ${key} 仍未走完頁面`)
}

/** 開啟手機版（390×844）活動編輯頁，回傳底部固定儲存列與其中的「儲存」 */
async function openMobileEditor(page: Page, entryId: string, title: string): Promise<{ saveBar: Locator; barSave: Locator }> {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/admin/content/events/${entryId}`)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.locator('[role="status"][aria-label="編輯器載入中"]')).toHaveCount(0, { timeout: 20_000 })
  await expect(page.getByRole('textbox', { name: /^活動說明/ })).toBeVisible()
  // 底部固定儲存列：同時含儲存狀態與「發布流程」連結的最內層區塊（側欄「儲存與發布」沒有這個連結）
  const saveBar = page
    .getByRole('main')
    .locator('div')
    .filter({ has: page.getByRole('link', { name: '發布流程', exact: true }) })
    .filter({ has: page.getByRole('status') })
    .last()
  const barSave = saveBar.getByRole('button', { name: '儲存', exact: true })
  await expect(barSave).toBeVisible()
  expect(await saveBar.evaluate((element) => getComputedStyle(element).position), '底部儲存列應固定在畫面底部').toBe('sticky')
  // 等 React 接手（焦點修正由前端程式處理）
  await expect
    .poll(() => barSave.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps$'))), { message: '編輯頁未完成 hydration' })
    .toBe(true)
  return { saveBar, barSave }
}

test.describe('手機版內容編輯頁：焦點不被固定列遮住（WCAG 2.4.11）', () => {
  test.skip(({ isMobile }) => !isMobile, '底部固定儲存列只在手機寬度出現（lg 以上隱藏）')

  test('390×844 依序 Tab、再反向 Shift+Tab 經過所有欄位與按鈕：每個取得焦點的元素都完整落在頂列與底部固定列之間', async ({
    page,
    db,
    unique,
    loginAs,
    supervisorRequest,
  }) => {
    test.setTimeout(120_000)
    const title = unique.name('E2E 焦點遮擋檢查活動')
    const entry = await createEventDraft(supervisorRequest, db, { title, slug: unique.slug('a11y-focus'), date: taipeiDate(14) })
    await loginAs('SUPERVISOR')
    const { saveBar } = await openMobileEditor(page, entry.id, title)

    // 從頁面最前面開始（焦點在 body），依序按 Tab 直到進入底部固定列
    await page.evaluate(() => {
      window.scrollTo({ top: 0, behavior: 'instant' })
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    })
    const forward = await walkFocus(page, saveBar, 'Tab', (sample) => sample.insideBar)
    // 再從底部固定列反向走回頁首（焦點回到頂列裡的元素為止）
    const backward = await walkFocus(page, saveBar, 'Shift+Tab', (sample) => !sample.insideBar && sample.fixedLayer)
    await test.info().attach('focus-samples.json', { body: JSON.stringify({ forward, backward }, null, 2), contentType: 'application/json' })

    // 表單欄位（標題、網址代稱、日期、地點、摘要、活動說明、報名、封面、SEO…）與側欄按鈕都要走過
    const scrolled = forward.filter((sample) => !sample.insideBar && !sample.fixedLayer)
    expect(scrolled.length, '經過的可聚焦元素太少，可能沒有走過整個表單').toBeGreaterThan(15)
    expect(forward.some((sample) => sample.name.includes('活動說明')), '應經過長文編輯區「活動說明」').toBe(true)

    expect.soft(forward.map(obscuredReason).filter(Boolean), '按 Tab 時，取得焦點的元素被頂列或底部固定列遮住（含焦點外框）').toEqual([])
    expect.soft(backward.map(obscuredReason).filter(Boolean), '按 Shift+Tab 時，取得焦點的元素被頂列或底部固定列遮住（含焦點外框）').toEqual([])
  })

  test('點選一半被底部固定列蓋住的欄位：取得焦點後整個欄位捲到固定列上方', async ({ page, db, unique, loginAs, supervisorRequest }) => {
    test.setTimeout(120_000)
    const title = unique.name('E2E 點選焦點遮擋活動')
    const entry = await createEventDraft(supervisorRequest, db, { title, slug: unique.slug('a11y-tap'), date: taipeiDate(15) })
    await loginAs('SUPERVISOR')
    const { saveBar } = await openMobileEditor(page, entry.id, title)

    for (const target of [page.getByRole('textbox', { name: /^摘要/ }), page.getByRole('textbox', { name: /^活動說明/ })]) {
      await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
      // 捲到欄位上緣剛好露出固定列上方 30px（其餘被固定列蓋住），點露出的那一段
      const offset = await target.evaluate((element, barElement) => {
        const barTop = barElement.getBoundingClientRect().top
        return element.getBoundingClientRect().top - (barTop - 30)
      }, await saveBar.elementHandle())
      await page.evaluate((delta) => window.scrollBy({ top: delta, behavior: 'instant' }), offset)
      const box = await target.boundingBox()
      if (!box) throw new Error('找不到欄位位置')
      await page.touchscreen.tap(box.x + Math.min(40, box.width / 2), box.y + 12)
      await expect(target).toBeFocused()
      const sample = await sampleFocus(saveBar)
      if (!sample) throw new Error('點選後沒有焦點')
      expect(obscuredReason(sample), `點選後欄位被固定列遮住：${sample.name}`).toBeNull()
    }
  })
})

// ── 共用：等畫面停下來 ───────────────────────────────────────

/** 等捲動停下（連續 8 個畫格位置不變）且有限次數的動畫、轉場都播完；最多等 timeout 毫秒 */
function waitForStill(page: Page, timeout = 5000): Promise<void> {
  return page.evaluate(async (limit) => {
    const deadline = performance.now() + limit
    let last = Number.NaN
    let still = 0
    while (performance.now() < deadline) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const running = document.getAnimations().some((animation) => {
        if (animation.playState !== 'running') return false
        const end = animation.effect?.getComputedTiming().endTime
        return typeof end === 'number' && Number.isFinite(end)
      })
      const y = window.scrollY
      still = y === last && !running ? still + 1 : 0
      last = y
      if (still >= 8) return
    }
  }, timeout)
}

async function waitForHydration(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [document.body, document.querySelector('main')].some(
            (element) => element !== null && Object.keys(element).some((key) => key.startsWith('__reactFiber$') || key.startsWith('__reactProps$')),
          ),
        ),
      { message: '頁面未完成 hydration' },
    )
    .toBe(true)
}

// ── 後台長文編輯區工具列（sticky） ────────────────────────────

/** 建一篇 60 段的法會活動並開啟編輯頁，等長文編輯器載入完成 */
async function openLongEventEditor(
  page: Page,
  request: APIRequestContext,
  db: E2EDatabase,
  unique: UniqueFactory,
  label: string,
): Promise<{ content: Locator; toolbar: Locator }> {
  const title = unique.name(`E2E ${label}`)
  const paragraphs = Array.from({ length: 60 }, (_, index) => `第 ${index + 1} 段：無障礙檢查用的長篇活動說明，捲到中間時工具列要黏在頂列下方。`)
  const entry = await createEntry(request, db, 'EVENT', {
    slug: unique.slug('a11y-toolbar'),
    payload: {
      ...eventPayload({ title, slug: unique.slug('a11y-toolbar-payload'), date: taipeiDate(16) }),
      description: { type: 'doc', content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) },
    },
  })
  await page.goto(`/admin/content/events/${entry.id}`)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await expect(page.locator('[role="status"][aria-label="編輯器載入中"]')).toHaveCount(0, { timeout: 20_000 })
  const content = page.getByRole('textbox', { name: /^活動說明/ })
  await expect(content).toContainText('第 60 段')
  return { content, toolbar: page.getByRole('toolbar', { name: /^活動說明/ }) }
}

/** 把長文的中間捲到畫面中間（編輯區上緣已在畫面外，工具列應黏住） */
async function scrollContentMiddle(page: Page, content: Locator): Promise<void> {
  await content.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    window.scrollBy({ top: rect.top + rect.height / 2 - window.innerHeight / 2, behavior: 'instant' })
  })
  await waitForStill(page)
}

test.describe('後台長文編輯區：捲到長文中間時工具列第一排完全看得到', () => {
  test('活動說明很長時捲到中間：工具列黏在可視範圍頂端，第一排按鈕不被頂列蓋住', async ({ page, db, unique, loginAs, supervisorRequest }) => {
    test.setTimeout(120_000)
    await loginAs('SUPERVISOR')
    const { content, toolbar } = await openLongEventEditor(page, supervisorRequest, db, unique, '工具列遮擋檢查活動')
    await scrollContentMiddle(page, content)

    const result = await toolbar.evaluate((bar) => {
      const container = bar.parentElement?.getBoundingClientRect()
      const barRect = bar.getBoundingClientRect()
      const buttons = [...bar.querySelectorAll<HTMLElement>('button')]
      const firstTop = Math.min(...buttons.map((button) => button.getBoundingClientRect().top))
      const firstRow = buttons.filter((button) => Math.abs(button.getBoundingClientRect().top - firstTop) < 2)
      const hidden = firstRow
        .map((button) => {
          const rect = button.getBoundingClientRect()
          const inset = 3
          const points = [
            [rect.left + rect.width / 2, rect.top + rect.height / 2],
            [rect.left + inset, rect.top + inset],
            [rect.right - inset, rect.top + inset],
            [rect.left + inset, rect.bottom - inset],
            [rect.right - inset, rect.bottom - inset],
          ] as const
          const covered = points
            .map(([x, y]) => document.elementFromPoint(x, y))
            .filter((hit) => !hit || !button.contains(hit))
            .map((hit) => (hit ? `${hit.tagName.toLowerCase()}${hit.closest('header') ? '（頂列）' : ''}` : '畫面外'))
          return covered.length ? `${button.textContent?.trim() || button.title}：${[...new Set(covered)].join('、')}` : null
        })
        .filter((item): item is string => item !== null)
      return { containerTop: container?.top ?? 0, toolbarTop: barRect.top, firstRowCount: firstRow.length, hidden }
    })
    await test.info().attach('toolbar-position.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' })
    // 情境確認：編輯區上緣已捲出畫面，工具列是黏住的狀態
    expect(result.containerTop, '編輯區上緣應已捲出畫面').toBeLessThan(0)
    expect(result.firstRowCount, '工具列第一排應有按鈕').toBeGreaterThan(0)
    expect(result.hidden, `工具列第一排按鈕被蓋住（工具列上緣 ${result.toolbarTop.toFixed(1)}px）`).toEqual([])
  })

  test('手機：工具列黏住時從內文按 Shift+Tab 回到工具列，頁面不跳動（8px 以內），按鈕不被頂列蓋住', async ({ page, db, unique, loginAs, supervisorRequest }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile-chromium', '桌面寬度沒有後台頂列與底部固定列')
    test.setTimeout(120_000)
    await loginAs('SUPERVISOR')
    const { content } = await openLongEventEditor(page, supervisorRequest, db, unique, '工具列 Shift+Tab 檢查活動')
    await scrollContentMiddle(page, content)

    // 點最靠近畫面中間的那一段，把游標放進內文（工具列此時黏在頂列下方）
    const paragraphIndex = await content.evaluate((element) => {
      const middle = window.innerHeight / 2
      const distances = [...element.querySelectorAll('p')].map((p) => {
        const rect = p.getBoundingClientRect()
        return Math.abs((rect.top + rect.bottom) / 2 - middle)
      })
      return distances.length ? distances.indexOf(Math.min(...distances)) : -1
    })
    expect(paragraphIndex, '畫面中間應有一段內文').toBeGreaterThanOrEqual(0)
    await content.locator('p').nth(paragraphIndex).click()
    await expect(content).toBeFocused()
    await waitForStill(page)

    const measure = () =>
      page.evaluate(() => {
        const bar = document.querySelector<HTMLElement>('[role="toolbar"][aria-label^="活動說明"]')
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const rect = active?.getBoundingClientRect()
        const covered = rect
          ? (
              [
                [rect.left + rect.width / 2, rect.top + rect.height / 2],
                [rect.left + 3, rect.top + 3],
                [rect.right - 3, rect.top + 3],
              ] as const
            )
              .map(([x, y]) => document.elementFromPoint(x, y))
              .filter((hit) => !hit || !active?.contains(hit))
              .map((hit) => (hit ? `${hit.tagName.toLowerCase()}${hit.closest('header') ? '（頂列）' : ''}` : '畫面外'))
          : []
        return {
          scrollY: window.scrollY,
          toolbarTop: bar?.getBoundingClientRect().top ?? Number.NaN,
          activeInToolbar: Boolean(active && bar?.contains(active)),
          activeName: active?.getAttribute('aria-label') || active?.title || active?.textContent?.trim().slice(0, 20) || '',
          activeTop: rect?.top ?? Number.NaN,
          covered,
        }
      })

    const before = await measure()
    await page.keyboard.press('Shift+Tab')
    await waitForStill(page)
    const after = await measure()
    const jump = Math.round((after.scrollY - before.scrollY) * 10) / 10
    await testInfo.attach('toolbar-shift-tab.json', { body: JSON.stringify({ jump, before, after }, null, 2), contentType: 'application/json' })

    expect(before.toolbarTop, '情境確認：工具列黏在頂列下方').toBeCloseTo(56, 0)
    expect(after.activeInToolbar, `Shift+Tab 後焦點應在工具列（目前：${after.activeName}）`).toBe(true)
    expect(after.covered, '工具列按鈕被蓋住').toEqual([])
    expect(Math.abs(jump), `Shift+Tab 回到黏住的工具列時頁面捲動了 ${jump}px（工具列本來就看得到，不需要捲動）`).toBeLessThanOrEqual(8)
  })
})

// ── 官網：焦點不被頁首蓋住、錨點停點 ───────────────────────────

interface PublicFocusSample {
  name: string
  /** 焦點元素本身在 fixed／sticky 區塊裡（頁首、段落導覽、LINE 浮動鈕、跳至主要內容）：不在檢查範圍 */
  fixedLayer: boolean
  /** 蓋住焦點元素（含焦點外框）的 fixed／sticky 區塊 */
  coveredBy: string[]
  top: number
  bottom: number
}

/** 量目前焦點元素（含 outline）有沒有被畫面上任何 fixed／sticky 區塊蓋住 */
async function samplePublicFocus(page: Page): Promise<PublicFocusSample | null> {
  await waitForStill(page, 3000)
  return page.evaluate(() => {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || active === document.body) return null
    const describe = (element: Element) => {
      const label = element.getAttribute('aria-label') ?? (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24)
      return `${element.tagName.toLowerCase()}「${label}」`
    }
    let fixedLayer = false
    for (let current: HTMLElement | null = active; current && !fixedLayer; current = current.parentElement) {
      const position = getComputedStyle(current).position
      fixedLayer = position === 'fixed' || position === 'sticky'
    }
    const style = getComputedStyle(active)
    const ring = style.outlineStyle !== 'none' ? Number.parseFloat(style.outlineWidth) + Math.max(0, Number.parseFloat(style.outlineOffset)) : 0
    const rect = active.getBoundingClientRect()
    const box = { top: rect.top - ring, bottom: rect.bottom + ring, left: rect.left - ring, right: rect.right + ring }
    const coveredBy: string[] = []
    if (!fixedLayer) {
      for (const element of document.querySelectorAll<HTMLElement>('body *')) {
        const elementStyle = getComputedStyle(element)
        if (elementStyle.position !== 'fixed' && elementStyle.position !== 'sticky') continue
        if (elementStyle.visibility === 'hidden' || Number(elementStyle.opacity) === 0 || element.contains(active) || active.contains(element)) continue
        const other = element.getBoundingClientRect()
        if (other.width === 0 || other.height === 0) continue
        const overlapX = Math.min(box.right, other.right) - Math.max(box.left, other.left)
        const overlapY = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top)
        if (overlapX > 0.5 && overlapY > 0.5) coveredBy.push(`${describe(element)} ${other.top.toFixed(0)}～${other.bottom.toFixed(0)}`)
      }
    }
    return { name: describe(active), fixedLayer, coveredBy, top: box.top, bottom: box.bottom }
  })
}

const PUBLIC_FOCUS_PAGES = ['/', '/services', '/about'] as const

/**
 * 把焦點移到下一個（backward 時為上一個）Tab 會停的元素。
 * - Chromium：直接按 Tab／Shift+Tab。
 * - WebKit：Safari 預設按 Tab 只停在表單欄位與按鈕、不停在連結（Mac 要按 Option+Tab，或在設定開啟「按 Tab 鍵反白顯示
 *   網頁上的每個項目」）。Playwright 的 WebKit 沒有對應的按鍵或設定：實測手機版 /services 按 Tab 或 Alt+Tab
 *   都只在「開啟選單」與頁面本身之間來回，按 200 次也走不到頁尾的連結。
 *   所以 WebKit 改成依 DOM 順序對同一批元素（連結、按鈕、欄位、tabindex ≥ 0）逐一呼叫 element.focus()。
 *   WebKit 的 Tab 與 focus() 走同一段「把焦點元素捲進畫面」的程式（同樣套用 html 的 scroll-padding-top）：
 *   在 /appointment 從頁尾按 Shift+Tab 往回走，和對同一批元素依序 focus() 比較，每一步的元素位置、捲動位置、
 *   焦點外框都相同（桌面、手機各 8 步）。檢查的仍是「瀏覽器把焦點元素捲進畫面後有沒有被頁首蓋住」。
 */
async function moveFocus(page: Page, browserName: string, backward: boolean): Promise<void> {
  if (browserName !== 'webkit') {
    await page.keyboard.press(backward ? 'Shift+Tab' : 'Tab')
    return
  }
  await page.evaluate((back) => {
    const tabbable = [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter(
      (element) =>
        element.tabIndex >= 0 &&
        !element.matches(':disabled') &&
        !element.closest('[inert]') &&
        element.getClientRects().length > 0 &&
        getComputedStyle(element).visibility !== 'hidden',
    )
    const index = tabbable.indexOf(document.activeElement as HTMLElement)
    const next = back ? (index === -1 ? tabbable.at(-1) : tabbable[index - 1]) : tabbable[index + 1]
    next?.focus()
  }, backward)
}

test.describe('官網手機版：Tab 與 Shift+Tab 時焦點不被頁首蓋住（WCAG 2.4.11）', () => {
  test.skip(({ isMobile }) => !isMobile, '頁首遮住焦點的情況出現在手機寬度；桌面另有既有的鍵盤測試')

  for (const path of PUBLIC_FOCUS_PAGES) {
    test(`${path}：依序 Tab 到頁尾、再 Shift+Tab 回頁首，每個焦點元素都不被固定區塊蓋住`, async ({ page, browserName, lockSiteSettings, lockDeities }) => {
      test.setTimeout(180_000)
      // 首頁、關於本宮的內容會被其他測試改動（homepage、site-settings、deity-lightbox），取鎖看 db:seed 的狀態
      if (path === '/') await lockSiteSettings()
      if (path === '/about') await lockDeities()
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
      await waitForHydration(page)
      await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: 'instant' })
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      })
      const lastFooterLink = page.locator('footer').locator('a, button').last()

      const forward: PublicFocusSample[] = []
      for (let count = 0; count < MAX_TABS; count++) {
        await moveFocus(page, browserName, false)
        const sample = await samplePublicFocus(page)
        if (sample) forward.push(sample)
        if (await lastFooterLink.evaluate((element) => element === document.activeElement)) break
      }
      expect(await lastFooterLink.evaluate((element) => element === document.activeElement), `按 ${MAX_TABS} 次 Tab 仍未走到頁尾`).toBe(true)

      const backward: PublicFocusSample[] = []
      for (let count = 0; count < MAX_TABS; count++) {
        await moveFocus(page, browserName, true)
        const sample = await samplePublicFocus(page)
        if (!sample) break
        backward.push(sample)
        // 回到頁首（header）裡的元素就停
        if (await page.evaluate(() => Boolean(document.activeElement?.closest('header')))) break
      }
      await test.info().attach(`public-focus${path.replace(/\//g, '-') || '-home'}.json`, {
        body: JSON.stringify({ forward, backward }, null, 2),
        contentType: 'application/json',
      })

      const scrolled = forward.filter((sample) => !sample.fixedLayer)
      expect(scrolled.length, '經過的可聚焦元素太少，可能沒有走完整頁').toBeGreaterThan(5)
      const report = (samples: PublicFocusSample[]) =>
        samples.filter((sample) => sample.coveredBy.length > 0).map((sample) => `${sample.name}（${sample.top.toFixed(0)}～${sample.bottom.toFixed(0)}）被 ${sample.coveredBy.join('、')} 蓋住`)
      expect.soft(report(forward), `${path} 按 Tab 時焦點被固定區塊蓋住`).toEqual([])
      expect.soft(report(backward), `${path} 按 Shift+Tab 時焦點被固定區塊蓋住`).toEqual([])
    })
  }
})

test.describe('官網 /about 段落導覽：錨點停點維持原位', () => {
  test('點段落導覽的每個連結：段落上緣停在手機 8.5rem（136px）、桌面 10rem（160px），不被頁首與段落導覽蓋住', async ({ page, lockDeities }, testInfo) => {
    test.setTimeout(120_000)
    await lockDeities()
    await page.goto('/about')
    await expect(page.locator('#main-deity')).toBeVisible()
    await waitForHydration(page)
    const subnav = page.getByRole('navigation', { name: '本頁段落' })
    const links = subnav.getByRole('link')
    const count = await links.count()
    expect(count, '段落導覽應有連結').toBeGreaterThan(2)
    const remPx = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize))
    const expected = (testInfo.project.name.startsWith('mobile') ? 8.5 : 10) * remPx

    const stops: Array<{ id: string; top: number; clamped: boolean; subnavBottom: number }> = []
    for (let index = 0; index < count; index++) {
      const link = links.nth(index)
      const id = ((await link.getAttribute('href')) ?? '').replace(/^#/, '')
      await link.click()
      await waitForStill(page)
      stops.push(
        await page.evaluate((sectionId) => {
          const section = document.getElementById(sectionId)
          const nav = document.querySelector('nav[aria-label="本頁段落"]')
          const maxScroll = document.documentElement.scrollHeight - window.innerHeight
          return {
            id: sectionId,
            top: Math.round((section?.getBoundingClientRect().top ?? Number.NaN) * 10) / 10,
            clamped: window.scrollY >= maxScroll - 1,
            subnavBottom: Math.round((nav?.getBoundingClientRect().bottom ?? 0) * 10) / 10,
          }
        }, id),
      )
    }
    await testInfo.attach('anchor-stops.json', { body: JSON.stringify({ expected, stops }, null, 2), contentType: 'application/json' })
    // 捲到頁面最底（最後幾段）時停點會受頁面長度限制，不比對
    const wrong = stops
      .filter((stop) => !stop.clamped && Math.abs(stop.top - expected) > 1.5)
      .map((stop) => `#${stop.id} 停在 ${stop.top}px（應為 ${expected}px）`)
    expect(stops.filter((stop) => !stop.clamped).length, '至少要有一段不受頁面長度限制').toBeGreaterThan(0)
    expect(wrong, '錨點停點跑掉').toEqual([])
    const hidden = stops.filter((stop) => stop.top < stop.subnavBottom - 0.5).map((stop) => `#${stop.id} 上緣 ${stop.top}px 在段落導覽下緣 ${stop.subnavBottom}px 之上`)
    expect(hidden, '段落上緣被段落導覽蓋住').toEqual([])
  })
})

// ── 神明照片放大視窗：大圖載入失敗時的提示文字 ────────────────────

/** 替一位陪祀設定照片並發布，執行 run 後還原公開內容與草稿（呼叫前須先取得 lockDeities） */
async function withDeityPhoto(
  request: APIRequestContext,
  db: E2EDatabase,
  unique: UniqueFactory,
  slug: string,
  run: (deity: { name: string; mediaId: string }) => Promise<void>,
): Promise<void> {
  const entry = await findEntryBySlug(db, 'DEITY', slug)
  const published = entry?.publishedPayload
  if (!entry || !isRecord(published) || typeof published.name !== 'string') throw new Error(`神明 ${slug} 沒有公開版本（db:seed 應建立）`)
  const name = published.name
  const mediaId = await uploadMediaViaApi(request, await createTestImage({ baseName: unique.slug(`a11y-lightbox-${slug}`), width: 900, height: 1200 }))
  await waitForMediaReady(db, mediaId)
  try {
    await saveDraft(request, db, entry, { ...published, image: { mediaId, alt: `${name}神像照片（無障礙檢查）`, focalX: 0.5, focalY: 0.5 } })
    await publishEntry(request, db, entry)
    await run({ name, mediaId })
  } finally {
    await restoreDeity(request, db, entry)
  }
}

async function restoreDeity(request: APIRequestContext, db: E2EDatabase, entry: ContentEntryState): Promise<void> {
  await restorePublishedPayload(request, db, entry, entry.publishedPayload)
  await saveDraft(request, db, entry, entry.draftPayload)
}

test.describe('神明照片放大視窗：大圖載入失敗的提示文字對比', () => {
  test('大圖載入失敗時「照片暫時無法顯示」壓在斜線底色上仍有 4.5:1', async ({ page, db, unique, supervisorRequest, lockDeities }) => {
    test.setTimeout(240_000)
    await lockDeities()
    await withDeityPhoto(supervisorRequest, db, unique, 'qingshui', async ({ name, mediaId }) => {
      await page.goto('/about')
      const trigger = page.locator('button[data-deity-trigger="qingshui"]')
      await expect(trigger).toBeVisible()
      await waitForHydration(page)
      await trigger.scrollIntoViewIfNeeded()
      // 縮圖和照片按鈕是同一張卡片裡的兄弟元素
      const thumbnail = page.getByRole('img', { name: `${name}神像照片（無障礙檢查）`, exact: true })
      await expect
        .poll(() => thumbnail.evaluate((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0), {
          message: '縮圖未載入',
        })
        .toBe(true)
      // 縮圖載入後才讓這張照片的請求失敗：視窗裡的大圖用較大的衍生圖，會重新下載而失敗
      await page.route(`**/media/${mediaId}/**`, (route) => route.abort())
      await trigger.click()
      const dialog = page.getByRole('dialog', { name, exact: true })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('img', { name: /照片暫時無法顯示/ })).toBeVisible()
      await waitForStill(page)
      await expectPlaceholderTextReadable(page, 1, 'dialog[open]')
    })
  })
})
