import type { Locator, Page } from '@playwright/test'
import { expectSaved, nameContaining, publishFromEditor } from '../support/admin-ui.ts'
import { readPath } from '../support/api.ts'
import { taipeiDate } from '../support/booking.ts'
import { createEntry, createEventDraft, readEntry } from '../support/content.ts'
import { expect, test } from '../support/fixtures.ts'
import { createTestImage, readMedia, uploadMediaViaApi, waitForMediaReady } from '../support/media.ts'
import { fetchPublicPage } from '../support/public-site.ts'

/*
 * 後台長文編輯器（Tiptap，components/admin/content/editor/、lib/rich-text-editor/）在真的瀏覽器裡的行為。
 * happy-dom 沒有排版與選取，單元測試測不到，所以用 E2E 驗證：
 *   - 工具列：內文段落、大標題（H2）、小標題（H3）、粗體、斜體、項目清單、編號清單、加入／移除連結、插入媒體庫圖片、復原、重做；
 *     WAI-ARIA toolbar 的鍵盤操作（Tab 只停一次、方向鍵、Home、End）；
 *   - 鍵盤快捷鍵：Ctrl+B、Ctrl+I、Ctrl+Z、Ctrl+Shift+Z（工具列 aria-keyshortcuts 宣告的那些）；
 *   - 連結只接受 https／http／mailto／tel 與站內路徑；
 *   - 插入圖片一律經由媒體庫選圖器，替代文字必填；
 *   - 貼上含危險 HTML（script、onerror、javascript: 連結、iframe、style…）只留下 allowlist 內的格式；
 *   - 自動儲存草稿後重新載入內容不變；發布後官網 SSR 與畫面顯示正確且安全。
 * 不提供標題與圖片的欄位（神明介紹、道長經歷）另外確認工具列與輸入規則。
 * 活動「活動說明」欄位提供全部功能，所以主要測試都在活動編輯頁。
 */

type XssWindow = Window & { __xss?: unknown }

/** 活動編輯頁的「活動說明」編輯區與工具列（等 Tiptap 延遲載入完成） */
async function openEventDescription(page: Page, entryId: string): Promise<{ editor: Locator; toolbar: Locator }> {
  await page.goto(`/admin/content/events/${entryId}`)
  await expect(page.locator('[role="status"][aria-label="編輯器載入中"]')).toHaveCount(0, { timeout: 20_000 })
  const editor = page.getByRole('textbox', { name: /^活動說明/ })
  const toolbar = page.getByRole('toolbar', { name: '活動說明格式工具列' })
  await expect(editor).toBeVisible()
  await expect(toolbar).toBeVisible()
  return { editor, toolbar }
}

/**
 * 清空編輯區，留下一個空段落，游標在其中。
 * 用 fill('')（選取編輯區全部內容後按 Delete）而不是 Ctrl／Cmd+A：Playwright 的 iPhone 模擬（mobile-webkit）
 * 不會因 Control+a 或 Meta+a 全選，fill 在 Chromium 與 WebKit 都可用。
 */
async function clearEditor(editor: Locator): Promise<void> {
  await editor.fill('')
  await expect(editor).toBeFocused()
  await expect(editor).toHaveText('')
  // 只剩一個一般段落（原本的標題、清單、圖片都不留下）
  await expect(editor.locator('xpath=./*')).toHaveCount(1)
  await expect(editor.locator('xpath=./p')).toHaveCount(1)
}

function tool(toolbar: Locator, label: string): Locator {
  return toolbar.getByRole('button', { name: label, exact: true })
}

async function pressTimes(page: Page, key: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await page.keyboard.press(key)
}

/**
 * 編輯區內容的簡化結構：每個區塊一行，只保留標籤、文字與 href。
 * 用來比較「重新載入前後」與「預期的格式」，不受 ProseMirror 的 class、選取狀態等影響。
 */
async function outline(editor: Locator): Promise<string[]> {
  return editor.evaluate((root) => {
    const describe = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
      if (!(node instanceof HTMLElement)) return ''
      if (node.tagName === 'BR' && node.classList.contains('ProseMirror-trailingBreak')) return ''
      const tag = node.tagName.toLowerCase()
      const href = node.getAttribute('href')
      return `<${tag}${href ? ` href=${href}` : ''}>${Array.from(node.childNodes).map(describe).join('')}</${tag}>`
    }
    return Array.from(root.children).map(describe)
  })
}

/** 以真的 paste 事件（DataTransfer）貼上 HTML，走 ProseMirror 的貼上解析 */
async function pasteHtml(editor: Locator, html: string, text: string): Promise<void> {
  await editor.evaluate(
    (element, data) => {
      const transfer = new DataTransfer()
      transfer.setData('text/html', data.html)
      transfer.setData('text/plain', data.text)
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
    },
    { html, text },
  )
}

async function draftDescription(db: Parameters<typeof readEntry>[0], entryId: string): Promise<unknown> {
  return readPath((await readEntry(db, entryId)).draftPayload, 'description')
}

/** 官網活動頁「活動說明」標題後面的長文區塊 */
function publicDescription(page: Page): Locator {
  return page.getByRole('heading', { level: 2, name: '活動說明', exact: true }).locator('xpath=following-sibling::div[1]')
}

const ALLOWED_NODES = new Set(['doc', 'paragraph', 'heading', 'text', 'bulletList', 'orderedList', 'listItem', 'hardBreak', 'mediaImage'])
const ALLOWED_MARKS = new Set(['bold', 'italic', 'link'])

/** 走訪長文 JSON，收集節點、標記、連結與文字 */
function inspectDoc(doc: unknown): { nodes: Set<string>; marks: Set<string>; hrefs: string[]; text: string } {
  const result = { nodes: new Set<string>(), marks: new Set<string>(), hrefs: [] as string[], text: '' }
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return
    const record = node as Record<string, unknown>
    if (typeof record.type === 'string') result.nodes.add(record.type)
    if (typeof record.text === 'string') result.text += record.text
    if (Array.isArray(record.marks)) {
      for (const mark of record.marks as Array<Record<string, unknown>>) {
        if (typeof mark.type === 'string') result.marks.add(mark.type)
        const href = readPath(mark, 'attrs.href')
        if (typeof href === 'string') result.hrefs.push(href)
      }
    }
    if (Array.isArray(record.content)) record.content.forEach(visit)
  }
  visit(doc)
  return result
}

/*
 * Tiptap 的 TrailingNode：最後一個區塊變成清單、標題或圖片時，會在編輯區最後補一個空段落，讓游標能移到下面繼續寫。
 * 這個段落只留在編輯區：存進草稿的內容不含文件最後的空段落（官網才不會多一行空白），所以
 *   - 編輯中的畫面比對「預期的格式」時略過最後的空段落；
 *   - 草稿、重新載入後的編輯區、官網則完整比對（不可以多出空段落）。
 */
function withoutTrailingEmptyBlocks(blocks: string[]): string[] {
  const result = [...blocks]
  while (result.at(-1) === '<p></p>') result.pop()
  return result
}

const text = (value: string, marks?: unknown[]) => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value })
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content })
const item = (value: string) => ({ type: 'listItem', content: [paragraph(text(value))] })

test.describe('後台長文編輯器（活動說明）', () => {
  test('工具列與快捷鍵排版、連結只接受安全網址；存草稿後重新載入不變；鍵盤操作工具列與復原／重做；發布後官網顯示相同格式', async ({
    page,
    db,
    request,
    unique,
    loginAs,
    openSession,
  }) => {
    test.setTimeout(120_000)
    await loginAs('SUPERVISOR')
    const slug = unique.slug('rte-format')
    const entry = await createEventDraft(page.context().request, db, { title: unique.name('E2E 長文編輯器排版'), slug, date: taipeiDate(20) })
    const { editor, toolbar } = await openEventDescription(page, entry.id)

    // 工具列宣告的快捷鍵
    await expect(tool(toolbar, '粗體')).toHaveAttribute('aria-keyshortcuts', 'Control+B')
    await expect(tool(toolbar, '斜體')).toHaveAttribute('aria-keyshortcuts', 'Control+I')
    await clearEditor(editor)

    // 大標題（工具列）
    await tool(toolbar, '大標題（H2）').click()
    await expect(tool(toolbar, '大標題（H2）')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.type('法會流程')
    await page.keyboard.press('Enter')
    await expect(tool(toolbar, '內文段落')).toHaveAttribute('aria-pressed', 'true')

    // 粗體（Ctrl+B，作用在選取的文字）、斜體（工具列，作用在接著輸入的文字）
    await page.keyboard.type('請於上午九點前報到')
    await pressTimes(page, 'ArrowLeft', 3)
    await pressTimes(page, 'Shift+ArrowLeft', 4)
    await page.keyboard.press('ControlOrMeta+b')
    await expect(tool(toolbar, '粗體')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('End')
    await page.keyboard.type('，')
    await tool(toolbar, '斜體').click()
    await expect(tool(toolbar, '斜體')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.type('攜帶身分證')
    await tool(toolbar, '斜體').click()
    await expect(tool(toolbar, '斜體')).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.type('。')
    await page.keyboard.press('Enter')

    // 項目清單與編號清單：連按兩次 Enter 離開清單
    await tool(toolbar, '項目清單').click()
    await expect(tool(toolbar, '項目清單')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.type('準備供品')
    await page.keyboard.press('Enter')
    await page.keyboard.type('穿著整齊')
    await pressTimes(page, 'Enter', 2)
    await tool(toolbar, '編號清單').click()
    await page.keyboard.type('報到')
    await page.keyboard.press('Enter')
    await page.keyboard.type('誦經')
    await pressTimes(page, 'Enter', 2)

    // 小標題
    await tool(toolbar, '小標題（H3）').click()
    await page.keyboard.type('聯絡方式')
    await page.keyboard.press('Enter')

    // 沒有選取文字時加入連結：要填網址與連結文字；javascript: 不接受
    await page.keyboard.type('活動詳情：')
    await tool(toolbar, '加入連結').click()
    const linkDialog = page.getByRole('dialog', { name: '加入連結' })
    await expect(linkDialog).toBeVisible()
    await linkDialog.getByLabel(/^連結網址/).fill('javascript:alert(document.cookie)')
    await linkDialog.getByLabel(/^連結文字/).fill('詳細說明')
    await linkDialog.getByRole('button', { name: '套用連結' }).click()
    await expect(linkDialog.getByText('只接受 https://、http://、mailto:、tel: 開頭的網址，或以 / 開頭的站內路徑')).toBeVisible()
    await expect(linkDialog.getByLabel(/^連結網址/)).toHaveAttribute('aria-invalid', 'true')
    await linkDialog.getByLabel(/^連結網址/).fill('//evil.example/path')
    await linkDialog.getByRole('button', { name: '套用連結' }).click()
    await expect(linkDialog.getByText('站內路徑請以單一斜線開頭，例如 /services')).toBeVisible()
    await linkDialog.getByLabel(/^連結網址/).fill('https://example.com/info')
    await linkDialog.getByRole('button', { name: '套用連結' }).click()
    await expect(linkDialog).toBeHidden()
    await expect(editor).toBeFocused()
    await page.keyboard.press('Enter')

    // 選取文字後加入連結：不需要連結文字欄
    await page.keyboard.type('或來電洽詢')
    await pressTimes(page, 'Shift+ArrowLeft', 4)
    await tool(toolbar, '加入連結').click()
    await expect(linkDialog).toBeVisible()
    await expect(linkDialog.getByLabel(/^連結文字/)).toHaveCount(0)
    await linkDialog.getByLabel(/^連結網址/).fill('tel:+886212345678')
    await linkDialog.getByRole('button', { name: '套用連結' }).click()
    await expect(linkDialog).toBeHidden()
    // 游標在連結內：「移除連結」可用、「加入連結」變成「編輯連結」
    await expect(tool(toolbar, '移除連結')).toBeEnabled()
    await expect(tool(toolbar, '編輯連結')).toBeVisible()

    const expectedOutline = [
      '<h2>法會流程</h2>',
      '<p>請於<strong>上午九點</strong>前報到，<em>攜帶身分證</em>。</p>',
      '<ul><li><p>準備供品</p></li><li><p>穿著整齊</p></li></ul>',
      '<ol><li><p>報到</p></li><li><p>誦經</p></li></ol>',
      '<h3>聯絡方式</h3>',
      '<p>活動詳情：<a href=https://example.com/info>詳細說明</a></p>',
      '<p>或<a href=tel:+886212345678>來電洽詢</a></p>',
    ]
    expect(withoutTrailingEmptyBlocks(await outline(editor))).toEqual(expectedOutline)

    // 自動儲存：草稿是 allowlist 格式（Tiptap 的 target、rel、class 等預設屬性都不存）
    const expectedDoc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [text('法會流程')] },
        paragraph(text('請於'), text('上午九點', [{ type: 'bold' }]), text('前報到，'), text('攜帶身分證', [{ type: 'italic' }]), text('。')),
        { type: 'bulletList', content: [item('準備供品'), item('穿著整齊')] },
        { type: 'orderedList', content: [item('報到'), item('誦經')] },
        { type: 'heading', attrs: { level: 3 }, content: [text('聯絡方式')] },
        paragraph(text('活動詳情：'), text('詳細說明', [{ type: 'link', attrs: { href: 'https://example.com/info' } }])),
        paragraph(text('或'), text('來電洽詢', [{ type: 'link', attrs: { href: 'tel:+886212345678' } }])),
      ],
    }
    // 編輯區最後的空段落（開頭打大標題時 TrailingNode 補的）不存進草稿
    await expect.poll(async () => draftDescription(db, entry.id), { timeout: 20_000 }).toEqual(expectedDoc)
    await expectSaved(page)

    // 重新載入：內容與格式完全不變（最後一段是一般段落，不會再補空段落），復原紀錄從頭開始
    await page.reload()
    const reloaded = await openEventDescription(page, entry.id)
    expect(await outline(reloaded.editor)).toEqual(expectedOutline)
    await expect(tool(reloaded.toolbar, '復原')).toBeDisabled()
    await expect(tool(reloaded.toolbar, '重做')).toBeDisabled()

    // 鍵盤操作工具列：從編輯區 Shift+Tab 回到工具列（只停一次），方向鍵與 Home／End 移動
    await reloaded.editor.locator('h3').click()
    await page.keyboard.press('Shift+Tab')
    await expect(tool(reloaded.toolbar, '內文段落')).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(tool(reloaded.toolbar, '大標題（H2）')).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(tool(reloaded.toolbar, '小標題（H3）')).toBeFocused()
    await expect(tool(reloaded.toolbar, '小標題（H3）')).toHaveAttribute('aria-pressed', 'true')
    // 停用的按鈕（移除連結、復原、重做）略過：End 停在「插入媒體庫圖片」
    await page.keyboard.press('End')
    await expect(tool(reloaded.toolbar, '插入媒體庫圖片')).toBeFocused()
    await page.keyboard.press('Home')
    await expect(tool(reloaded.toolbar, '內文段落')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(tool(reloaded.toolbar, '插入媒體庫圖片')).toBeFocused()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    // Enter 套用格式後焦點回到編輯區：小標題變成大標題
    await page.keyboard.press('Enter')
    await expect(reloaded.editor).toBeFocused()
    await expect(reloaded.editor.locator('h2')).toHaveCount(2)
    await expect(reloaded.editor.locator('h3')).toHaveCount(0)

    // 復原／重做（Ctrl+Z、Ctrl+Shift+Z）與工具列按鈕狀態
    await page.keyboard.press('ControlOrMeta+z')
    await expect(reloaded.editor.locator('h3')).toHaveText('聯絡方式')
    await expect(tool(reloaded.toolbar, '重做')).toBeEnabled()
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(reloaded.editor.locator('h3')).toHaveCount(0)
    await tool(reloaded.toolbar, '復原').click()
    await expect(reloaded.editor.locator('h3')).toHaveText('聯絡方式')
    expect(await outline(reloaded.editor)).toEqual(expectedOutline)
    await expect.poll(async () => draftDescription(db, entry.id), { timeout: 20_000 }).toEqual(expectedDoc)
    await expectSaved(page)

    // 發布：官網 SSR 輸出相同的格式；外部連結另開新視窗並帶 noopener，tel: 不另開
    await publishFromEditor(page)
    await expect.poll(async () => (await readEntry(db, entry.id)).publishedRevisionId).not.toBeNull()

    const ssr = await fetchPublicPage(request, `/events/${slug}`)
    expect(ssr.status).toBe(200)
    expect(ssr.body).toMatch(/<h2[^>]*>(?:<span>)?法會流程/)
    expect(ssr.body).toMatch(/<strong[^>]*>上午九點<\/strong>/)
    expect(ssr.body).toMatch(/<em>攜帶身分證<\/em>/)

    const visitor = await openSession()
    await visitor.goto(`/events/${slug}`)
    const description = publicDescription(visitor)
    await expect(description.getByRole('heading', { level: 2, name: '法會流程' })).toBeVisible()
    await expect(description.getByRole('heading', { level: 3, name: '聯絡方式' })).toBeVisible()
    await expect(description.locator('strong')).toHaveText('上午九點')
    await expect(description.locator('em')).toHaveText('攜帶身分證')
    await expect(description.locator('ul > li')).toHaveText(['準備供品', '穿著整齊'])
    await expect(description.locator('ol > li')).toHaveText(['報到', '誦經'])
    const external = description.getByRole('link', { name: nameContaining('詳細說明') })
    await expect(external).toHaveAttribute('href', 'https://example.com/info')
    await expect(external).toHaveAttribute('target', '_blank')
    await expect(external).toHaveAttribute('rel', 'noopener noreferrer')
    const phone = description.getByRole('link', { name: '來電洽詢' })
    await expect(phone).toHaveAttribute('href', 'tel:+886212345678')
    await expect(phone).not.toHaveAttribute('target', /.+/)
  })

  test('貼上含危險 HTML：script、事件屬性、javascript: 連結、iframe、外部圖片與不支援的格式都被清掉，只留文字與允許的格式；官網也安全', async ({
    page,
    db,
    request,
    unique,
    loginAs,
    openSession,
  }) => {
    test.setTimeout(120_000)
    await loginAs('SUPERVISOR')
    const slug = unique.slug('rte-paste')
    const entry = await createEventDraft(page.context().request, db, { title: unique.name('E2E 長文貼上清理'), slug, date: taipeiDate(21) })
    const dialogs: string[] = []
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message())
      void dialog.dismiss()
    })

    const { editor } = await openEventDescription(page, entry.id)
    await clearEditor(editor)
    const html = [
      '<p>安全文字<script>window.__xss = "script"; alert("script")</script></p>',
      '<img src="https://evil.example/x.png" onerror="window.__xss = \'img\'; alert(\'img\')">',
      '<p><a href="javascript:window.__xss=\'link\'">惡意連結</a> 與 <a href="https://example.com/ok" onclick="window.__xss=\'click\'" target="_self" class="x">正常連結</a>',
      ' 與 <a href="//evil.example/protocol-relative">相對協定</a> 與 <a href="data:text/html,<script>alert(1)</script>">資料網址</a></p>',
      '<iframe src="https://evil.example/frame" onload="window.__xss=\'iframe\'"></iframe>',
      '<p style="color:red;background:url(javascript:alert(1))" onmouseover="window.__xss=\'hover\'"><strong>粗體保留</strong><u>底線</u><s>刪除線</s></p>',
      '<h1>一級標題</h1><blockquote>引用</blockquote><pre><code>code()</code></pre>',
      '<svg onload="window.__xss=\'svg\'"><circle r="1"/></svg>',
      '<figure data-media-image data-media-id="not-a-uuid"><img src="https://evil.example/fake.png" alt="假圖"></figure>',
      '<form action="https://evil.example"><input value="表單欄位"><button>送出按鈕</button></form>',
    ].join('')
    await pasteHtml(editor, html, '安全文字')

    await expect(editor).toContainText('安全文字')
    await expect(editor).toContainText('一級標題')
    // 沒有可執行的內容進入頁面
    await expect(editor.locator('script, iframe, img, svg, style, form, input, button, h1, blockquote, pre, code, u, s')).toHaveCount(0)
    // 沒有任何事件屬性、style 或可載入外部資源的屬性（target、class 等無害屬性在存檔時另外確認已去掉）
    const attributeNames = await editor.evaluate((root) => [...new Set(Array.from(root.querySelectorAll('*')).flatMap((element) => element.getAttributeNames()))])
    expect(attributeNames.filter((name) => name.startsWith('on') || ['style', 'src', 'srcdoc', 'action', 'formaction', 'xlink:href'].includes(name))).toEqual([])
    await expect(editor.locator('a')).toHaveCount(1)
    await expect(editor.locator('a')).toHaveAttribute('href', 'https://example.com/ok')
    // 不安全的連結只留下文字
    for (const label of ['惡意連結', '相對協定', '資料網址']) {
      await expect(editor.getByText(label)).toBeVisible()
      await expect(editor.locator('a', { hasText: label })).toHaveCount(0)
    }
    await expect(editor.locator('strong')).toHaveText('粗體保留')
    expect(await page.evaluate(() => (window as XssWindow).__xss)).toBeUndefined()

    // 草稿只有 allowlist 內的節點、標記與連結
    await expect.poll(async () => inspectDoc(await draftDescription(db, entry.id)).text, { timeout: 20_000 }).toContain('粗體保留')
    await expectSaved(page)
    const saved = await draftDescription(db, entry.id)
    const found = inspectDoc(saved)
    expect([...found.nodes].filter((node) => !ALLOWED_NODES.has(node))).toEqual([])
    expect(found.nodes.has('mediaImage')).toBe(false)
    expect([...found.marks].filter((mark) => !ALLOWED_MARKS.has(mark))).toEqual([])
    expect(found.hrefs).toEqual(['https://example.com/ok'])
    for (const label of ['安全文字', '惡意連結', '正常連結', '相對協定', '資料網址', '粗體保留', '底線', '刪除線', '一級標題', '引用', 'code()']) {
      expect(found.text).toContain(label)
    }
    const savedJson = JSON.stringify(saved)
    for (const forbidden of ['__xss', 'javascript', 'evil.example', 'onerror', 'onclick', 'alert', 'data:text', '_self', '"class"', '"target"']) {
      expect(savedJson, `草稿不應含有「${forbidden}」`).not.toContain(forbidden)
    }

    // 發布後官網：SSR HTML 不含任何注入內容；瀏覽器端沒有執行任何腳本
    await publishFromEditor(page)
    await expect.poll(async () => (await readEntry(db, entry.id)).publishedRevisionId).not.toBeNull()
    const ssr = await fetchPublicPage(request, `/events/${slug}`)
    expect(ssr.status).toBe(200)
    expect(ssr.body).toContain('粗體保留')
    for (const forbidden of ['__xss', 'javascript:', 'evil.example', 'onerror=', 'onmouseover=']) {
      expect(ssr.html, `官網 HTML 不應含有「${forbidden}」`).not.toContain(forbidden)
    }

    const visitor = await openSession()
    const visitorDialogs: string[] = []
    visitor.on('dialog', (dialog) => {
      visitorDialogs.push(dialog.message())
      void dialog.dismiss()
    })
    await visitor.goto(`/events/${slug}`)
    const description = publicDescription(visitor)
    await expect(description).toContainText('粗體保留')
    await expect(description.locator('script, iframe, img, svg, form, [onerror], [onclick], [style]')).toHaveCount(0)
    const links = description.getByRole('link')
    await expect(links).toHaveCount(1)
    await expect(links).toHaveAttribute('href', 'https://example.com/ok')
    await expect(links).toHaveAttribute('rel', 'noopener noreferrer')
    expect(await visitor.evaluate(() => (window as XssWindow).__xss)).toBeUndefined()
    expect([...dialogs, ...visitorDialogs]).toEqual([])
  })

  test('插入媒體庫圖片：只能經由選圖器、替代文字必填；可編輯說明與移除；重新載入後仍在；發布後官網顯示衍生圖與說明', async ({
    page,
    db,
    request,
    unique,
    loginAs,
    openSession,
  }) => {
    test.setTimeout(120_000)
    await loginAs('SUPERVISOR')
    const api = page.context().request
    const image = await createTestImage({ baseName: unique.slug('rte-image'), width: 1600, height: 1000 })
    const mediaId = await uploadMediaViaApi(api, image)
    await waitForMediaReady(db, mediaId)
    const mediaTitle = (await readMedia(db, mediaId)).title
    const slug = unique.slug('rte-image')
    const entry = await createEventDraft(api, db, { title: unique.name('E2E 長文插入圖片'), slug, date: taipeiDate(22) })

    const { editor, toolbar } = await openEventDescription(page, entry.id)
    await clearEditor(editor)
    await page.keyboard.type('法會現場照片如下：')

    await tool(toolbar, '插入媒體庫圖片').click()
    const imageDialog = page.getByRole('dialog', { name: '插入媒體庫圖片' })
    await expect(imageDialog).toBeVisible()
    // 沒選照片時不能插入；替代文字欄位跟著照片，選了照片才出現
    await imageDialog.getByRole('button', { name: '插入圖片' }).click()
    await expect(imageDialog.getByText('請選擇一張照片')).toBeVisible()
    await expect(imageDialog.getByLabel(/^替代文字/)).toHaveCount(0)

    // 經由選圖器選圖（長文圖片不裁切，沒有「調整顯示」步驟）
    await imageDialog.getByRole('button', { name: '選擇圖片' }).click()
    const picker = page.getByRole('dialog', { name: '選擇圖片' })
    await picker.getByLabel('搜尋').fill(mediaTitle)
    await picker.getByRole('option', { name: nameContaining(mediaTitle) }).click()
    await expect(picker.getByRole('button', { name: '下一步：調整顯示' })).toHaveCount(0)
    await picker.getByRole('button', { name: '使用這張圖片' }).click()
    await expect(picker).toBeHidden()
    await expect(imageDialog.getByText('請選擇一張照片')).toHaveCount(0)

    // 只有一個替代文字欄位（選圖元件裡跟著這張照片的欄位），必填；這張照片在媒體庫沒有預設替代文字
    const altField = imageDialog.getByLabel(/^替代文字/)
    await expect(altField).toHaveCount(1)
    await expect(imageDialog.getByLabel(/^替代文字\s*必填/)).toHaveAttribute('aria-required', 'true')
    await expect(altField).toHaveValue('')
    const alt = `E2E 正殿法會現場 ${unique.suffix}`
    await altField.fill('   ')
    await imageDialog.getByRole('button', { name: '插入圖片' }).click()
    await expect(imageDialog.getByText('請填寫替代文字')).toBeVisible()
    await expect(altField).toHaveAttribute('aria-invalid', 'true')
    // 逐字輸入（和真的打字一樣，每個字一次輸入事件）：修正前存下的只有第一個字
    await altField.clear()
    await altField.pressSequentially(alt)
    await expect(altField).toHaveValue(alt)
    await expect(imageDialog.getByText('請填寫替代文字')).toHaveCount(0)
    await imageDialog.getByLabel(/^圖片說明\s*選填/).fill('正殿一景')
    await imageDialog.getByRole('button', { name: '插入圖片' }).click()
    await expect(imageDialog).toBeHidden()

    // 編輯區以 w960 衍生圖預覽，並顯示替代文字與說明
    const figure = editor.locator('figure').filter({ has: page.locator(`img[src="/media/${mediaId}/w960"]`) })
    await expect(figure).toHaveCount(1)
    await expect(figure.locator('img')).toHaveAttribute('alt', alt)
    await expect(figure).toContainText(`替代文字：${alt}`)
    await expect(figure).toContainText('說明：正殿一景')
    await expect(page.getByText(/字數 [\d,]+／20,000，圖片 1 張/)).toBeVisible()
    // 圖片後面留著一個空段落，游標可以移到圖片下面繼續寫
    await expect(editor.locator('xpath=./*[last()]')).toHaveJSProperty('tagName', 'P')

    // 編輯圖片：帶入目前的替代文字與說明，改說明
    await figure.getByRole('button', { name: '編輯圖片' }).click()
    const editDialog = page.getByRole('dialog', { name: '編輯圖片' })
    await expect(editDialog.getByLabel(/^替代文字/)).toHaveCount(1)
    await expect(editDialog.getByLabel(/^替代文字\s*必填/)).toHaveValue(alt)
    await expect(editDialog.getByLabel(/^圖片說明\s*選填/)).toHaveValue('正殿一景')
    await editDialog.getByLabel(/^圖片說明\s*選填/).fill('正殿法會一景')
    await editDialog.getByRole('button', { name: '更新圖片' }).click()
    await expect(editDialog).toBeHidden()
    await expect(figure).toContainText('說明：正殿法會一景')

    // 草稿只存媒體 id 與文字（沒有 src），替代文字是完整的輸入；編輯區圖片後的空段落不存
    const expectedImage = { type: 'mediaImage', attrs: { mediaId, alt, caption: '正殿法會一景' } }
    await expect
      .poll(async () => draftDescription(db, entry.id), { timeout: 20_000 })
      .toEqual({ type: 'doc', content: [paragraph(text('法會現場照片如下：')), expectedImage] })
    await expectSaved(page)

    // 重新載入後圖片仍在
    await page.reload()
    const reloaded = await openEventDescription(page, entry.id)
    const reloadedFigure = reloaded.editor.locator('figure').filter({ has: page.locator(`img[src="/media/${mediaId}/w960"]`) })
    await expect(reloadedFigure).toContainText(`替代文字：${alt}`)
    await expect(reloadedFigure).toContainText('說明：正殿法會一景')
    await expect.poll(() => reloadedFigure.locator('img').evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)

    // 發布後官網：w960 衍生圖、替代文字與說明，匿名可載入
    await publishFromEditor(page)
    await expect.poll(async () => (await readEntry(db, entry.id)).publishedRevisionId).not.toBeNull()
    const ssr = await fetchPublicPage(request, `/events/${slug}`)
    expect(ssr.body).toContain(`/media/${mediaId}/w960`)
    expect(ssr.body).toContain('正殿法會一景')

    const visitor = await openSession()
    await visitor.goto(`/events/${slug}`)
    const publicImage = publicDescription(visitor).locator(`figure img[src="/media/${mediaId}/w960"]`)
    await expect(publicImage).toHaveAttribute('alt', alt)
    await expect(publicDescription(visitor).locator('figure figcaption')).toHaveText('正殿法會一景')
    await expect.poll(() => publicImage.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    // 圖片是最後一段：後面沒有多一行空白
    await expect(publicDescription(visitor).locator('xpath=./*[last()]')).toHaveJSProperty('tagName', 'FIGURE')
    await expect(publicDescription(visitor).locator('p[aria-hidden="true"]')).toHaveCount(0)

    // 移除圖片（只改草稿）
    await reloadedFigure.getByRole('button', { name: '移除圖片' }).click()
    await expect(reloaded.editor.locator('figure')).toHaveCount(0)
    await expect(page.getByText(/圖片 1 張/)).toHaveCount(0)
    await expect
      .poll(async () => draftDescription(db, entry.id), { timeout: 20_000 })
      .toEqual({ type: 'doc', content: [paragraph(text('法會現場照片如下：'))] })
  })
})

test.describe('後台長文編輯器（不提供標題與圖片的欄位）', () => {
  test('神明介紹：工具列沒有標題與圖片按鈕；輸入「## 」或貼上標題都保持一般段落', async ({ page, db, unique, loginAs }) => {
    await loginAs('SUPERVISOR')
    const entry = await createEntry(page.context().request, db, 'DEITY', {
      slug: unique.slug('rte-deity'),
      payload: { kind: 'DEITY', name: unique.name('E2E 長文神明'), category: 'COMPANION' },
    })
    await page.goto(`/admin/content/deities/${entry.id}`)
    await expect(page.locator('[role="status"][aria-label="編輯器載入中"]')).toHaveCount(0, { timeout: 20_000 })
    const editor = page.getByRole('textbox', { name: /^介紹/ })
    const toolbar = page.getByRole('toolbar', { name: '介紹格式工具列' })
    await expect(editor).toBeVisible()

    for (const label of ['內文段落', '大標題（H2）', '小標題（H3）', '插入媒體庫圖片']) {
      await expect(tool(toolbar, label)).toHaveCount(0)
    }
    for (const label of ['粗體', '斜體', '項目清單', '編號清單', '加入連結']) {
      await expect(tool(toolbar, label)).toBeVisible()
    }

    await clearEditor(editor)
    await page.keyboard.type('## 不是標題')
    await page.keyboard.press('Enter')
    await pasteHtml(editor, '<h2>貼上的標題</h2><p>貼上的段落</p>', '貼上的標題')
    await expect(editor.locator('h1, h2, h3, h4')).toHaveCount(0)
    await expect(editor.locator('p')).toHaveText(['## 不是標題', '貼上的標題', '貼上的段落'])

    await expect
      .poll(async () => inspectDoc(readPath((await readEntry(db, entry.id)).draftPayload, 'description')).text, { timeout: 20_000 })
      .toBe('## 不是標題貼上的標題貼上的段落')
    const saved = inspectDoc(readPath((await readEntry(db, entry.id)).draftPayload, 'description'))
    expect(saved.nodes.has('heading')).toBe(false)
  })
})
