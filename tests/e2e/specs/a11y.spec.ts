import AxeBuilder from '@axe-core/playwright'
import type { APIRequestContext, Locator, Page, TestInfo } from '@playwright/test'
import type { ImpactValue, NodeResult, Result } from 'axe-core'
import { nameContaining } from '../support/admin-ui.ts'
import {
  chooseRadio,
  clickNext,
  createPublicAppointment,
  createSlot,
  dateOptionName,
  DEFAULT_BOOKING_SERVICE_SLUG,
  enableOnlineBooking,
  expectBookingStep,
  fillApplicant,
  findAppointmentByReference,
  randomMobile,
  readReceiptReference,
  slotOptionName,
  taipeiDate,
} from '../support/booking.ts'
import { isRecord } from '../support/api.ts'
import { createEventDraft, createPublishedEvent, findEntryBySlug, publishEntry, restorePublishedPayload, saveDraft, type ContentEntryState } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { createTestImage, findMediaByFilename, uploadMediaViaApi, waitForMediaReady } from '../support/media.ts'
import type { E2EDatabase } from '../support/db.ts'
import type { UniqueFactory } from '../support/unique.ts'

/*
 * 自動無障礙檢查（axe-core）：官網與後台主要頁面，桌面（desktop-chromium）與手機（mobile-chromium，390px）都掃。
 * - 規則：WCAG 2.0／2.1 A、AA 與 WCAG 2.2 AA（tags 見 WCAG_TAGS）；axe 的 best-practice 規則不在範圍內。
 * - 失敗規則：critical／serious 的違規讓測試失敗，但列在 KNOWN_ISSUES 的「已知問題」除外（待使用者決定，見各項說明）；
 *   moderate／minor 不讓測試失敗。每個畫面的完整結果（含 axe 無法自動判斷、需要人工確認的 incomplete）以 JSON 附在測試報告。
 * - 掃描前等畫面穩定：完成 hydration、沒有載入中或 aria-busy、捲過整頁讓捲動淡入（Reveal）與延遲載入的圖片都出現，
 *   有限次數的動畫與轉場都播完（無限循環的裝飾動畫除外），再捲回頁首。
 * - 只掃頁面本身：iframe 內容（聯絡頁的 Google 地圖）是第三方內容，不掃（iframe 本身的 title 仍會檢查）。
 * - 會被其他測試改動的共用內容先取鎖：首頁與聯絡頁取 lockSiteSettings（homepage／site-settings 會改），
 *   關於本宮取 lockDeities（deity-lightbox 會替神明加照片），掃到的都是 db:seed 的狀態。
 * 官網沒有獨立的神明頁：主祀、陪祀與護法神明都在 /about（#main-deity、#deities、#guardians）。
 * 開啟狀態另外掃：官網手機選單展開、神明照片放大視窗（先替兩位陪祀設定照片並發布，測完還原）、
 * 後台下架確認對話框（含原因欄位，開啟時與原因未填的錯誤）。這些畫面掃描前不捲動頁面（見 settle 的 scrollPage）。
 * 手機選單只在 lg（1024px）以下出現：桌面 project 改用 900×800 的窄視窗開啟。
 */

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/** 掃描的畫面（名稱同時用於附件與已知問題清單） */
const SCREENS = {
  home: '官網：首頁',
  about: '官網：關於本宮（含神明介紹）',
  services: '官網：服務項目列表',
  serviceDetail: '官網：服務詳細頁',
  events: '官網：法會活動列表',
  eventDetail: '官網：活動詳細頁',
  bookingStep1: '官網：線上預約第 1 步（選擇服務）',
  bookingStep2: '官網：線上預約第 2 步（日期時段）',
  bookingStep3Errors: '官網：線上預約第 3 步（聯絡資料，顯示驗證錯誤）',
  bookingStep4: '官網：線上預約第 4 步（確認資料）',
  bookingReceipt: '官網：線上預約送出完成',
  contact: '官網：聯絡交通',
  privacy: '官網：隱私權',
  notFound: '官網：404',
  mobileMenu: '官網：手機選單（展開）',
  deityLightbox: '官網：神明照片放大視窗',
  login: '後台：登入',
  dashboard: '後台：工作總覽',
  appointments: '後台：預約列表',
  appointmentDetail: '後台：預約詳細',
  slots: '後台：時段設定',
  contentList: '後台：內容列表（法會活動）',
  contentEdit: '後台：內容編輯（法會活動）',
  unpublishDialog: '後台：下架確認對話框（含原因欄位）',
  unpublishDialogError: '後台：下架確認對話框（原因未填的錯誤）',
  media: '後台：媒體庫',
  mediaLongNames: '後台：媒體庫（名稱很長的照片）',
  mediaUploadLongNames: '後台：媒體庫上傳清單（名稱很長的照片）',
  users: '後台：帳號管理',
} as const

type ScreenKey = keyof typeof SCREENS
type Viewport = 'desktop' | 'mobile'

interface KnownIssue {
  /** axe 規則 id */
  rule: string
  /** 出現的畫面 */
  screens: readonly ScreenKey[]
  /**
   * 違規元素的特徵：與 axe 的 selector（target，多段以空白相接）或元素 HTML 開頭比對，任一符合即可。
   * axe 產生的 selector 不固定（屬性值含括號等字元時會改用 class 與 nth-child），寫特徵時以 HTML 為準較穩定。
   */
  element: RegExp
  /** 只在某個寬度出現時填寫；未填表示兩種寬度都可能出現 */
  viewport?: Viewport
  /** 一行中文說明 */
  note: string
}

/**
 * 已知問題，待使用者決定：目前已存在的 critical／serious 違規。這些不讓測試失敗，但沒有列在這裡的新違規會。
 * 修好之後請把對應項目刪除；報告附件的 notSeenKnownIssues 會列出本次沒有出現的項目。
 */
// 2026-12-12：原本的時段月曆日期格（label-content-name-mismatch）與媒體庫卡片名稱連結（target-size）都已修正，目前沒有已知問題
const KNOWN_ISSUES: readonly KnownIssue[] = []

const BLOCKING_IMPACTS: ReadonlySet<ImpactValue> = new Set<ImpactValue>(['critical', 'serious'])

interface NodeSummary {
  rule: string
  impact: ImpactValue | null
  target: string
  html: string
  summary: string
  help: string
  helpUrl: string
}

interface ScanReport {
  screen: string
  url: string
  project: string
  counts: { blockingNew: number; blockingKnown: number; advisory: number; incomplete: number; passedRules: number }
  blockingNew: NodeSummary[]
  blockingKnown: Array<NodeSummary & { note: string }>
  advisory: NodeSummary[]
  /** axe 無法自動判斷、需要人工確認的項目（例如文字壓在漸層或照片上時的對比） */
  incomplete: NodeSummary[]
  notSeenKnownIssues: string[]
  /** 本畫面通過的規則（確認哪些規則實際檢查過，例如 target-size、color-contrast） */
  passedRules: string[]
}

function targetText(node: NodeResult): string {
  return node.target.map((part) => (Array.isArray(part) ? part.join(' >>> ') : String(part))).join(' ')
}

function summarize(rule: Result, node: NodeResult): NodeSummary {
  return {
    rule: rule.id,
    impact: node.impact ?? rule.impact ?? null,
    target: targetText(node),
    html: node.html.length > 240 ? `${node.html.slice(0, 240)}…` : node.html,
    summary: (node.failureSummary ?? [...node.any, ...node.all, ...node.none].map((check) => check.message).join('；')).replace(/\s+/g, ' ').trim(),
    help: rule.help,
    helpUrl: rule.helpUrl,
  }
}

function viewportOf(testInfo: TestInfo): Viewport {
  return testInfo.project.name.startsWith('mobile') ? 'mobile' : 'desktop'
}

function knownIssuesFor(screen: ScreenKey, viewport: Viewport): KnownIssue[] {
  return KNOWN_ISSUES.filter((issue) => issue.screens.includes(screen) && (issue.viewport === undefined || issue.viewport === viewport))
}

function describeKnown(issue: KnownIssue): string {
  return `${issue.rule} ${issue.element.source}：${issue.note}`
}

/** 有限次數的動畫或轉場仍在播放（無限循環的裝飾動畫不算） */
function hasRunningFiniteAnimation(): boolean {
  return document.getAnimations().some((animation) => {
    if (animation.playState !== 'running') return false
    const end = animation.effect?.getComputedTiming().endTime
    return typeof end === 'number' && Number.isFinite(end)
  })
}

interface SettleOptions {
  /**
   * 捲過整頁觸發捲動淡入與延遲載入的圖片（預設 true）。選單、對話框等開啟狀態設為 false：
   * 開啟前已用一般掃描等過整頁，開啟後背景頁面鎖住捲動，不必也不該再捲。
   */
  scrollPage?: boolean
}

/**
 * 等畫面穩定：hydration 完成、沒有載入中、捲動淡入的段落與圖片都已出現、動畫播完。
 * 呼叫前由各測試先等該畫面的就緒條件（通常是 h1 或特定資料）出現。
 */
async function settle(page: Page, { scrollPage = true }: SettleOptions = {}): Promise<void> {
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

  const busy = page.locator('[aria-busy="true"], .animate-pulse, [role="status"][aria-label="編輯器載入中"]').filter({ visible: true })
  const loadingStatus = page.getByRole('status').filter({ hasText: /載入中|正在載入|正在查詢|正在更新/ })
  await expect(busy).toHaveCount(0, { timeout: 20_000 })
  await expect(loadingStatus).toHaveCount(0, { timeout: 20_000 })

  // 捲過整頁：觸發捲動淡入（Reveal）與延遲載入的圖片，再回到頁首
  if (scrollPage) {
    await page.evaluate(async () => {
      const step = Math.max(200, Math.floor(window.innerHeight * 0.6))
      for (let top = 0; top < document.documentElement.scrollHeight; top += step) {
        window.scrollTo({ top, behavior: 'instant' })
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 40)))
      }
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
      await new Promise((resolve) => setTimeout(resolve, 100))
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
    await expect(page.locator('.reveal:not([data-visible="true"])')).toHaveCount(0)
  }
  await expect
    .poll(() => page.evaluate(() => [...document.images].every((image) => image.complete)), { message: '圖片未載入完成', timeout: 20_000 })
    .toBe(true)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await expect.poll(() => page.evaluate(hasRunningFiniteAnimation), { message: '動畫或轉場未播完', timeout: 20_000 }).toBe(false)
  await expect(busy).toHaveCount(0)
  await expect(loadingStatus).toHaveCount(0)
}

/**
 * 掃描目前畫面並附上 JSON；新的 critical／serious 違規以 soft assertion 記錄（同一測試的其他畫面照常掃完）。
 */
async function scanScreen(page: Page, testInfo: TestInfo, screen: ScreenKey, options?: SettleOptions): Promise<void> {
  await settle(page, options)
  // options() 會整個取代先前的設定（含 withTags 設的 runOnly），一定要先呼叫 options 再 withTags
  const results = await new AxeBuilder({ page }).options({ iframes: false }).withTags(WCAG_TAGS).analyze()

  const viewport = viewportOf(testInfo)
  const known = knownIssuesFor(screen, viewport)
  const seen = new Set<KnownIssue>()
  const report: ScanReport = {
    screen: SCREENS[screen],
    url: page.url(),
    project: testInfo.project.name,
    counts: { blockingNew: 0, blockingKnown: 0, advisory: 0, incomplete: 0, passedRules: results.passes.length },
    blockingNew: [],
    blockingKnown: [],
    advisory: [],
    incomplete: results.incomplete.flatMap((rule) => rule.nodes.map((node) => summarize(rule, node))),
    notSeenKnownIssues: [],
    passedRules: results.passes.map((rule) => rule.id).sort(),
  }

  for (const rule of results.violations) {
    for (const node of rule.nodes) {
      const item = summarize(rule, node)
      if (item.impact === null || !BLOCKING_IMPACTS.has(item.impact)) {
        report.advisory.push(item)
        continue
      }
      const match = known.find((issue) => issue.rule === rule.id && (issue.element.test(item.target) || issue.element.test(node.html)))
      if (match) {
        seen.add(match)
        report.blockingKnown.push({ ...item, note: match.note })
      } else {
        report.blockingNew.push(item)
      }
    }
  }
  report.notSeenKnownIssues = known.filter((issue) => !seen.has(issue)).map(describeKnown)
  report.counts.blockingNew = report.blockingNew.length
  report.counts.blockingKnown = report.blockingKnown.length
  report.counts.advisory = report.advisory.length
  report.counts.incomplete = report.incomplete.length

  await testInfo.attach(`a11y-${screen}.json`, { body: JSON.stringify(report, null, 2), contentType: 'application/json' })
  for (const description of report.notSeenKnownIssues) {
    testInfo.annotations.push({ type: '已知無障礙問題本次未出現', description: `${SCREENS[screen]}：${description}` })
  }

  const message = `${SCREENS[screen]} 有新的 critical／serious 無障礙違規（若確認為既有問題，加入 KNOWN_ISSUES 並註明待決定）`
  expect.soft(report.blockingNew.map((item) => `${item.rule}（${item.impact}）${item.target}：${item.help}`), message).toEqual([])
}

/**
 * 每個項目（卡片或清單列）裡的照片名稱連結：看得到的框不可超出項目左右邊界，高度至少 24px（WCAG 2.5.8）。
 * 名稱是行內連結、外層才裁切時，連結框會撐到整個檔名的寬度，axe 會認為和隔壁的連結重疊。
 */
async function expectNameLinksInside(items: Locator, testInfo: TestInfo, attachName: string, label: string): Promise<void> {
  const boxes = await items.evaluateAll((elements) =>
    elements.map((item) => {
      const link = item.querySelector<HTMLElement>('a[href^="/admin/media/"]:not([aria-hidden="true"])')
      const box = item.getBoundingClientRect()
      const rect = link?.getBoundingClientRect()
      return { name: link?.textContent ?? '', itemLeft: box.left, itemRight: box.right, left: rect?.left ?? 0, right: rect?.right ?? 0, height: rect?.height ?? 0 }
    }),
  )
  await testInfo.attach(attachName, { body: JSON.stringify(boxes, null, 2), contentType: 'application/json' })
  expect(boxes.some((box) => box.name.includes('long-name')), `${label}應有名稱很長的照片`).toBe(true)
  const outside = boxes
    .filter((box) => box.left < box.itemLeft - 0.5 || box.right > box.itemRight + 0.5 || box.height < 24)
    .map((box) => `${box.name}：連結 ${box.left.toFixed(0)}～${box.right.toFixed(0)}（高 ${box.height.toFixed(1)}），項目 ${box.itemLeft.toFixed(0)}～${box.itemRight.toFixed(0)}`)
  expect.soft(outside, `${label}的名稱連結超出範圍或高度不足 24px`).toEqual([])
}

// ── 神明照片放大視窗的測試資料：替兩位陪祀設定照片並發布，掃完還原 ─────────────

/** 同一區（陪祀）有兩位以上有照片時，視窗才有「上一位／下一位」與計數，掃描範圍較完整 */
const LIGHTBOX_DEITY_SLUGS = ['qingshui', 'dongyue'] as const

interface LightboxDeity {
  entry: ContentEntryState
  slug: string
  name: string
}

async function seededCompanionDeity(db: E2EDatabase, slug: string): Promise<LightboxDeity> {
  const entry = await findEntryBySlug(db, 'DEITY', slug)
  const published = entry?.publishedPayload
  if (!entry || entry.archived || !isRecord(published) || typeof published.name !== 'string') {
    throw new Error(`神明 ${slug} 沒有公開版本（db:seed 應建立 ORIGINAL_DEITIES）`)
  }
  return { entry, slug, name: published.name }
}

/**
 * 替神明設定照片與一段介紹並發布，執行 run 後把公開內容與草稿逐筆還原（同 deity-lightbox.spec.ts 的做法）。
 * 呼叫前須先取得 lockDeities。
 */
async function withDeityPhotos(
  request: APIRequestContext,
  db: E2EDatabase,
  unique: UniqueFactory,
  deities: readonly LightboxDeity[],
  run: () => Promise<void>,
): Promise<void> {
  const changed: ContentEntryState[] = []
  try {
    const mediaIds = await Promise.all(
      deities.map(async ({ slug }) => {
        const mediaId = await uploadMediaViaApi(request, await createTestImage({ baseName: unique.slug(`a11y-deity-${slug}`), width: 900, height: 1200 }))
        await waitForMediaReady(db, mediaId)
        return mediaId
      }),
    )
    for (const [index, { entry, name }] of deities.entries()) {
      const mediaId = mediaIds[index]
      if (mediaId === undefined || !isRecord(entry.publishedPayload)) throw new Error(`缺少 ${name} 的測試圖片或公開內容`)
      changed.push(entry)
      await saveDraft(request, db, entry, {
        ...entry.publishedPayload,
        image: { mediaId, alt: `${name}神像照片（無障礙檢查）`, focalX: 0.5, focalY: 0.5 },
        description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: `${name}的無障礙檢查用介紹。` }] }] },
      })
      await publishEntry(request, db, entry)
    }
    await run()
  } finally {
    await restoreDeities(request, db, changed)
  }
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

test.describe.configure({ mode: 'parallel' })

test.describe('無障礙自動檢查：官網', () => {
  test('首頁', async ({ page, lockSiteSettings }, testInfo) => {
    test.setTimeout(180_000)
    await lockSiteSettings()
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
    await scanScreen(page, testInfo, 'home')
  })

  test('關於本宮（含主祀、陪祀與護法神明介紹）', async ({ page, lockDeities }, testInfo) => {
    test.setTimeout(240_000)
    await lockDeities()
    await page.goto('/about')
    await expect(page.locator('#main-deity')).toBeVisible()
    await expect(page.locator('#deities')).toBeVisible()
    await scanScreen(page, testInfo, 'about')
  })

  test('服務項目列表與服務詳細頁', async ({ page, db, request }, testInfo) => {
    const service = await enableOnlineBooking(db, request)
    await page.goto('/services')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await scanScreen(page, testInfo, 'services')

    await page.goto(`/services/${DEFAULT_BOOKING_SERVICE_SLUG}`)
    await expect(page.getByRole('heading', { level: 1, name: service.name })).toBeVisible()
    await scanScreen(page, testInfo, 'serviceDetail')
  })

  test('法會活動列表與活動詳細頁', async ({ page, db, unique, supervisorRequest }, testInfo) => {
    const title = unique.name('E2E 無障礙檢查法會')
    const slug = unique.slug('a11y-event')
    await createPublishedEvent(supervisorRequest, db, { title, slug, date: taipeiDate(10), summary: '無障礙自動檢查用的活動摘要。' })

    await page.goto('/events')
    await expect(page.getByRole('heading', { level: 1, name: '法會活動' })).toBeVisible()
    await expect(page.getByRole('link', { name: nameContaining(title) }).first()).toBeVisible()
    await scanScreen(page, testInfo, 'events')

    await page.goto(`/events/${slug}`)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await scanScreen(page, testInfo, 'eventDetail')
  })

  test('線上預約：四個步驟（含聯絡資料驗證錯誤）與送出完成', async ({ page, db, request, unique }, testInfo) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })

    await page.goto('/appointment')
    await expectBookingStep(page, 1)
    await expect(page.getByRole('radio', { name: nameContaining(service.name) })).toBeAttached()
    await scanScreen(page, testInfo, 'bookingStep1')

    await chooseRadio(page, nameContaining(service.name))
    await clickNext(page)
    await expectBookingStep(page, 2)
    await chooseRadio(page, dateOptionName(slot))
    await expect(page.getByRole('radio', { name: slotOptionName(slot) })).toBeAttached()
    await scanScreen(page, testInfo, 'bookingStep2')

    await chooseRadio(page, slotOptionName(slot))
    await clickNext(page)
    await expectBookingStep(page, 3)
    // 什麼都不填就按下一步：欄位旁顯示錯誤並聚焦第一個錯誤欄位
    await clickNext(page)
    await expect(page.getByText('請填寫姓名')).toBeVisible()
    await expect(page.getByLabel('姓名')).toHaveAttribute('aria-invalid', 'true')
    await scanScreen(page, testInfo, 'bookingStep3Errors')

    await fillApplicant(page, { name: unique.name('無障礙信眾'), phone: randomMobile() })
    await clickNext(page)
    await expectBookingStep(page, 4)
    await scanScreen(page, testInfo, 'bookingStep4')

    await page.getByRole('button', { name: '送出申請' }).click()
    await readReceiptReference(page)
    await scanScreen(page, testInfo, 'bookingReceipt')
  })

  test('聯絡交通', async ({ page, lockSiteSettings }, testInfo) => {
    test.setTimeout(180_000)
    await lockSiteSettings()
    await page.goto('/contact')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await scanScreen(page, testInfo, 'contact')
  })

  test('隱私權', async ({ page }, testInfo) => {
    await page.goto('/privacy')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await scanScreen(page, testInfo, 'privacy')
  })

  test('404', async ({ page, unique }, testInfo) => {
    const response = await page.goto(`/${unique.slug('a11y-missing')}`)
    expect(response?.status()).toBe(404)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await scanScreen(page, testInfo, 'notFound')
  })

  test('手機選單展開', async ({ page }, testInfo) => {
    // 選單按鈕只在 lg（1024px）以下出現：桌面 project 改用窄視窗（例如縮小的瀏覽器視窗、平板）
    if (viewportOf(testInfo) === 'desktop') await page.setViewportSize({ width: 900, height: 800 })
    await page.goto('/services')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await settle(page)

    await page.getByRole('button', { name: '開啟選單' }).click()
    await expect(page.getByRole('button', { name: '關閉選單' })).toHaveAttribute('aria-expanded', 'true')
    const menu = page.getByRole('navigation', { name: '行動版導覽' })
    await expect(menu).toBeVisible()
    await expect(menu.getByRole('link', { name: '服務項目' })).toHaveAttribute('aria-current', 'page')
    await scanScreen(page, testInfo, 'mobileMenu', { scrollPage: false })
  })

  test('神明照片放大視窗（陪祀，含上一位／下一位與計數）', async ({ page, db, unique, supervisorRequest, lockDeities }, testInfo) => {
    // 含上傳與等待媒體處理、等其他測試釋放 lockDeities 鎖與掃完還原的時間
    test.setTimeout(240_000)
    await lockDeities()
    const deities = await Promise.all(LIGHTBOX_DEITY_SLUGS.map((slug) => seededCompanionDeity(db, slug)))
    const [first] = deities
    if (!first) throw new Error('缺少要設定照片的神明')

    await withDeityPhotos(supervisorRequest, db, unique, deities, async () => {
      await page.goto('/about')
      const trigger = page.locator(`button[data-deity-trigger="${first.slug}"]`)
      await expect(trigger).toBeVisible()
      await settle(page)

      await trigger.click()
      const dialog = page.getByRole('dialog', { name: first.name, exact: true })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('button', { name: /^下一位/ })).toBeVisible()
      const photo = dialog.getByRole('img', { name: `${first.name}神像照片（無障礙檢查）`, exact: true })
      await expect
        .poll(() => photo.evaluate((element) => (element as HTMLImageElement).complete && (element as HTMLImageElement).naturalWidth > 0), {
          message: '視窗內的大圖未載入',
        })
        .toBe(true)
      await scanScreen(page, testInfo, 'deityLightbox', { scrollPage: false })
    })
  })
})

test.describe('無障礙自動檢查：後台', () => {
  test('登入頁', async ({ page }, testInfo) => {
    await page.goto('/admin/login')
    await expect(page.getByRole('heading', { name: '登入後台' })).toBeVisible()
    await scanScreen(page, testInfo, 'login')
  })

  test('工作總覽', async ({ page, loginAs }, testInfo) => {
    await loginAs('SUPERVISOR')
    await page.goto('/admin')
    await expect(page.getByRole('heading', { level: 1, name: '工作總覽' })).toBeVisible()
    await scanScreen(page, testInfo, 'dashboard')
  })

  test('預約列表與預約詳細', async ({ page, db, request, unique, loginAs }, testInfo) => {
    const service = await enableOnlineBooking(db, request)
    const slot = await createSlot(db, { serviceIds: [service.serviceId], capacity: 1 })
    const reference = await createPublicAppointment(request, {
      serviceId: service.serviceId,
      slotId: slot.id,
      applicant: { name: unique.name('無障礙檢查對象'), phone: randomMobile(), lineId: 'a11y-line', note: '無障礙自動檢查用的備註' },
    })
    const appointment = await findAppointmentByReference(db, reference)
    if (!appointment) throw new Error('找不到剛建立的預約')
    await loginAs('SUPERVISOR')

    await page.goto('/admin/appointments')
    await expect(page.getByRole('heading', { level: 1, name: '預約管理' })).toBeVisible()
    await expect(page.getByText(/^共 \d+ 筆/)).toBeVisible()
    await scanScreen(page, testInfo, 'appointments')

    await page.goto(`/admin/appointments/${appointment.id}`)
    await expect(page.getByRole('heading', { level: 1, name: `預約 ${reference}` })).toBeVisible()
    await scanScreen(page, testInfo, 'appointmentDetail')
  })

  test('時段設定', async ({ page, db, request, loginAs }, testInfo) => {
    const service = await enableOnlineBooking(db, request)
    await createSlot(db, { serviceIds: [service.serviceId], capacity: 2 })
    await loginAs('SUPERVISOR')
    await page.goto('/admin/slots')
    await expect(page.getByRole('heading', { level: 1, name: '時段設定' })).toBeVisible()
    await scanScreen(page, testInfo, 'slots')
  })

  test('內容列表與內容編輯（法會活動）', async ({ page, db, unique, loginAs, supervisorRequest }, testInfo) => {
    const title = unique.name('E2E 無障礙編輯活動')
    const entry = await createEventDraft(supervisorRequest, db, { title, slug: unique.slug('a11y-draft'), date: taipeiDate(12) })
    await loginAs('SUPERVISOR')

    await page.goto('/admin/content/events')
    await expect(page.getByRole('heading', { level: 1, name: '法會活動' })).toBeVisible()
    await scanScreen(page, testInfo, 'contentList')

    await page.goto(`/admin/content/events/${entry.id}`)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await scanScreen(page, testInfo, 'contentEdit')
  })

  test('下架確認對話框（含原因欄位）：開啟時與原因未填的錯誤', async ({ page, db, unique, loginAs, supervisorRequest }, testInfo) => {
    const title = unique.name('E2E 無障礙下架活動')
    const entry = await createPublishedEvent(supervisorRequest, db, { title, slug: unique.slug('a11y-unpublish'), date: taipeiDate(11) })
    await loginAs('SUPERVISOR')
    await page.goto(`/admin/content/events/${entry.id}`)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await settle(page)

    await page.getByRole('button', { name: '下架', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: `下架這個活動？` })
    await expect(dialog).toBeVisible()
    const reason = dialog.getByRole('textbox', { name: /下架用途與原因/ })
    await expect(reason).toBeFocused()
    // 影響範圍確認完才掃（載入中的提示不在 settle 的清單內）
    await expect(dialog.getByText('正在確認影響範圍')).toHaveCount(0, { timeout: 20_000 })
    await scanScreen(page, testInfo, 'unpublishDialog', { scrollPage: false })

    // 不填原因就按「下架」：顯示錯誤並聚焦原因欄位，對話框保持開啟
    await dialog.getByRole('button', { name: '下架', exact: true }).click()
    await expect(dialog.getByText('請填寫下架用途與原因')).toBeVisible()
    await expect(reason).toHaveAttribute('aria-invalid', 'true')
    await expect(reason).toBeFocused()
    await scanScreen(page, testInfo, 'unpublishDialogError', { scrollPage: false })

    await dialog.getByRole('button', { name: '取消', exact: true }).click()
    await expect(dialog).toBeHidden()
  })

  test('媒體庫（含名稱很長的照片）', async ({ page, db, unique, loginAs, supervisorRequest }, testInfo) => {
    // 先上傳一般名稱，再上傳兩張名稱遠超過卡片寬度的照片（較新的排在前面，左右相鄰）
    const baseNames = [unique.slug('a11y-media'), ...[1, 2].map(() => unique.slug('a11y-media-long-name-photo-of-the-main-hall-and-the-altar'))]
    for (const baseName of baseNames) {
      const mediaId = await uploadMediaViaApi(supervisorRequest, await createTestImage({ baseName, width: 800, height: 600 }))
      await waitForMediaReady(db, mediaId)
    }
    await loginAs('SUPERVISOR')
    await page.goto('/admin/media')
    await expect(page.getByRole('heading', { level: 1, name: '照片與媒體庫' })).toBeVisible()
    await scanScreen(page, testInfo, 'media')

    // 只列出這個測試上傳的照片：長名稱的卡片一定在畫面上、而且彼此相鄰，不靠當時媒體庫剛好有什麼資料
    await page.goto(`/admin/media?q=${encodeURIComponent(unique.suffix)}`)
    const cards = page.getByRole('list', { name: '照片' }).getByRole('listitem')
    await expect(cards).toHaveCount(baseNames.length)
    await expectNameLinksInside(cards, testInfo, 'media-name-links.json', '媒體庫卡片')
    await scanScreen(page, testInfo, 'mediaLongNames')
  })

  test('媒體庫上傳清單（上傳名稱很長的照片）', async ({ page, db, unique, loginAs }, testInfo) => {
    test.setTimeout(90_000)
    // 檔名約 160 字：桌面寬度的上傳清單列也放不下（使用者電腦上的原始檔名常常很長）
    const longLabel = 'a11y-upload-long-name-photo-of-the-main-hall-and-the-altar-taken-at-the-lantern-festival-night-ceremony-with-offerings-and-incense'
    const images = await Promise.all([1, 2].map(() => createTestImage({ baseName: unique.slug(longLabel), width: 800, height: 600 })))
    await loginAs('SUPERVISOR')
    await page.goto('/admin/media')
    await expect(page.getByRole('heading', { level: 1, name: '照片與媒體庫' })).toBeVisible()
    // 檔案欄位包在 label「上傳照片」內（role=button）
    await page
      .getByRole('button', { name: '上傳照片', exact: true })
      .setInputFiles(images.map((image) => ({ name: image.name, mimeType: image.mimeType, buffer: image.buffer })))
    const rows = page.getByRole('list', { name: '上傳清單' }).getByRole('listitem')
    await expect(rows).toHaveCount(images.length)
    // 處理完成後檔名才變成連結（指向照片詳細頁）
    for (const image of images) {
      await expect.poll(async () => (await findMediaByFilename(db, image.name))?.status, { timeout: 45_000 }).toBe('READY')
    }
    await expect(rows.getByRole('link')).toHaveCount(images.length, { timeout: 15_000 })
    await expectNameLinksInside(rows, testInfo, 'upload-name-links.json', '上傳清單')
    await scanScreen(page, testInfo, 'mediaUploadLongNames')
  })

  test('帳號管理', async ({ page, loginAs }, testInfo) => {
    await loginAs('SUPERVISOR')
    await page.goto('/admin/users')
    await expect(page.getByRole('heading', { level: 1, name: '管理員帳號' })).toBeVisible()
    await scanScreen(page, testInfo, 'users')
  })
})
