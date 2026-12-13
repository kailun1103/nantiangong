import {
  HEADING_LEVELS,
  RICH_TEXT_LIMITS,
  emptyRichTextDoc,
  isAllowedHref,
  isMediaId,
  type HeadingLevel,
  type RichTextBlock,
  type RichTextDoc,
  type RichTextInline,
  type RichTextListItem,
  type RichTextMark,
} from './allowlist'

/*
 * 編輯器輸出（Tiptap JSON）→ allowlist 格式：
 * - 只保留允許的節點、標記與屬性（Tiptap 會帶出 target、rel、class 等預設屬性，這裡一律去掉）；
 * - 不認得的節點保留其中文字（變成段落），不讓內容無聲消失；不允許的連結改為純文字。
 * 輸入是任意 JSON（unknown），也用於讀取伺服器資料後放進編輯器前的整理。
 */

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function childrenOf(node: JsonRecord): unknown[] {
  return Array.isArray(node.content) ? node.content : []
}

function isHeadingLevel(value: unknown): value is HeadingLevel {
  return HEADING_LEVELS.some((level) => level === value)
}

function normalizeMarks(value: unknown): RichTextMark[] {
  if (!Array.isArray(value)) return []
  const marks: RichTextMark[] = []
  for (const mark of value) {
    if (!isRecord(mark)) continue
    if ((mark.type === 'bold' || mark.type === 'italic') && !marks.some((m) => m.type === mark.type)) {
      marks.push({ type: mark.type })
    } else if (mark.type === 'link' && !marks.some((m) => m.type === 'link')) {
      const href = isRecord(mark.attrs) && typeof mark.attrs.href === 'string' ? mark.attrs.href.trim() : ''
      if (isAllowedHref(href)) marks.push({ type: 'link', attrs: { href } })
    }
  }
  return marks
}

/** 行內內容：文字與換行；其他行內節點只保留文字 */
function normalizeInline(nodes: unknown[]): RichTextInline[] {
  const result: RichTextInline[] = []
  for (const node of nodes) {
    if (!isRecord(node)) continue
    if (node.type === 'text' && typeof node.text === 'string' && node.text) {
      const marks = normalizeMarks(node.marks)
      result.push(marks.length ? { type: 'text', text: node.text, marks } : { type: 'text', text: node.text })
    } else if (node.type === 'hardBreak') {
      result.push({ type: 'hardBreak' })
    } else {
      result.push(...normalizeInline(childrenOf(node)))
    }
  }
  return result
}

function paragraphOf(inline: RichTextInline[]): RichTextBlock {
  return inline.length ? { type: 'paragraph', content: inline } : { type: 'paragraph' }
}

function normalizeListItems(nodes: unknown[]): RichTextListItem[] {
  const items: RichTextListItem[] = []
  for (const node of nodes) {
    if (!isRecord(node)) continue
    const blocks = node.type === 'listItem' ? normalizeBlocks(childrenOf(node)) : normalizeBlocks([node])
    // listItem 至少要有一個段落（Tiptap schema：paragraph block*）
    if (blocks[0]?.type !== 'paragraph') blocks.unshift({ type: 'paragraph' })
    items.push({ type: 'listItem', content: blocks })
  }
  return items
}

function normalizeBlock(node: JsonRecord): RichTextBlock[] {
  switch (node.type) {
    case 'paragraph':
      return [paragraphOf(normalizeInline(childrenOf(node)))]
    case 'heading': {
      const level = isRecord(node.attrs) && isHeadingLevel(node.attrs.level) ? node.attrs.level : 2
      const inline = normalizeInline(childrenOf(node))
      return [inline.length ? { type: 'heading', attrs: { level }, content: inline } : { type: 'heading', attrs: { level } }]
    }
    case 'bulletList': {
      const items = normalizeListItems(childrenOf(node))
      return items.length ? [{ type: 'bulletList', content: items }] : []
    }
    case 'orderedList': {
      const items = normalizeListItems(childrenOf(node))
      if (!items.length) return []
      const start = isRecord(node.attrs) ? node.attrs.start : undefined
      return typeof start === 'number' && Number.isInteger(start) && start !== 1 && start >= 0 && start <= 100_000
        ? [{ type: 'orderedList', attrs: { start }, content: items }]
        : [{ type: 'orderedList', content: items }]
    }
    case 'mediaImage': {
      const attrs = isRecord(node.attrs) ? node.attrs : {}
      if (!isMediaId(attrs.mediaId)) return []
      const alt = typeof attrs.alt === 'string' ? attrs.alt.trim() : ''
      const caption = typeof attrs.caption === 'string' ? attrs.caption.trim() : ''
      return [{ type: 'mediaImage', attrs: caption ? { mediaId: attrs.mediaId, alt, caption } : { mediaId: attrs.mediaId, alt } }]
    }
    case 'text':
    case 'hardBreak':
      return [paragraphOf(normalizeInline([node]))]
    default: {
      // 不認得的區塊：若內含區塊就逐一整理，否則把文字收成段落
      const children = childrenOf(node)
      const blockChildren = children.filter((child) => isRecord(child) && child.type !== 'text' && child.type !== 'hardBreak')
      if (blockChildren.length) return normalizeBlocks(children)
      const inline = normalizeInline(children)
      return inline.length ? [paragraphOf(inline)] : []
    }
  }
}

function normalizeBlocks(nodes: unknown[]): RichTextBlock[] {
  const blocks: RichTextBlock[] = []
  for (const node of nodes) {
    if (isRecord(node)) blocks.push(...normalizeBlock(node))
  }
  return blocks
}

function isEmptyParagraph(block: RichTextBlock): boolean {
  return block.type === 'paragraph' && !block.content?.length
}

/**
 * 去掉文件最後的空段落。編輯器（Tiptap 的 TrailingNode）在最後一個區塊是清單、標題或圖片時，會自動補一個空段落，
 * 讓游標能移到下面繼續寫；那個段落只在編輯時需要，存進草稿會讓官網內容最後多一行空白。
 * 只整理文件最外層的結尾：中間的空段落是作者刻意留的空行，保留。
 */
function withoutTrailingEmptyParagraphs(blocks: RichTextBlock[]): RichTextBlock[] {
  let end = blocks.length
  while (end > 0 && isEmptyParagraph(blocks[end - 1])) end -= 1
  return end === blocks.length ? blocks : blocks.slice(0, end)
}

/**
 * 任意 JSON → allowlist 長文；不是文件時回傳空白文件。
 * 文件最後的空段落不保留（見 withoutTrailingEmptyParagraphs）；整份都是空段落時為只有一個空段落的空白文件。
 */
export function normalizeRichTextDoc(value: unknown): RichTextDoc {
  if (!isRecord(value) || value.type !== 'doc') return emptyRichTextDoc()
  const content = withoutTrailingEmptyParagraphs(normalizeBlocks(childrenOf(value)))
  return content.length ? { type: 'doc', content } : emptyRichTextDoc()
}

function blockWithoutHeadings(block: RichTextBlock): RichTextBlock {
  switch (block.type) {
    case 'heading':
      return block.content ? { type: 'paragraph', content: block.content } : { type: 'paragraph' }
    case 'bulletList':
    case 'orderedList':
      return { ...block, content: block.content.map((item) => ({ ...item, content: item.content.map(blockWithoutHeadings) })) }
    default:
      return block
  }
}

/** 標題改成一般段落（保留文字與行內格式）；給不提供標題的欄位載入舊內容用 */
export function headingsToParagraphs(doc: RichTextDoc): RichTextDoc {
  return { ...doc, content: doc.content.map(blockWithoutHeadings) }
}

export function isRichTextDoc(value: unknown): value is RichTextDoc {
  return isRecord(value) && value.type === 'doc' && Array.isArray(value.content)
}

/* ---------- 統計與提示 ---------- */

export interface RichTextStats {
  /** 純文字字數（以字元計；含圖片替代文字與說明） */
  textLength: number
  /** JSON 大小（位元組） */
  jsonBytes: number
  depth: number
  nodeCount: number
  imageCount: number
}

export interface RichTextIssue {
  code: 'TEXT_TOO_LONG' | 'JSON_TOO_LARGE' | 'TOO_DEEP' | 'TOO_MANY_NODES' | 'IMAGE_ALT_MISSING' | 'IMAGE_TEXT_TOO_LONG'
  message: string
}

function charLength(text: string): number {
  return [...text].length
}

export function richTextStats(doc: RichTextDoc): RichTextStats {
  let textLength = 0
  let nodeCount = 0
  let imageCount = 0
  let depth = 0
  const walk = (node: unknown, level: number) => {
    if (!isRecord(node)) return
    nodeCount += 1
    depth = Math.max(depth, level)
    if (node.type === 'text' && typeof node.text === 'string') textLength += charLength(node.text)
    if (node.type === 'mediaImage') {
      imageCount += 1
      // 與後端相同：圖片替代文字與說明也計入字數
      const attrs = isRecord(node.attrs) ? node.attrs : {}
      if (typeof attrs.alt === 'string') textLength += charLength(attrs.alt)
      if (typeof attrs.caption === 'string') textLength += charLength(attrs.caption)
    }
    for (const child of childrenOf(node)) walk(child, level + 1)
  }
  walk(doc, 1)
  const jsonBytes = new TextEncoder().encode(JSON.stringify(doc)).length
  return { textLength, jsonBytes, depth, nodeCount, imageCount }
}

/** 前端提示用的檢查（字數、大小、深度、節點數、圖片說明）；後端會再完整驗證 */
export function richTextIssues(doc: RichTextDoc, stats: RichTextStats = richTextStats(doc)): RichTextIssue[] {
  const issues: RichTextIssue[] = []
  const limits = RICH_TEXT_LIMITS
  if (stats.textLength > limits.maxTextLength) {
    issues.push({ code: 'TEXT_TOO_LONG', message: `內文超過 ${limits.maxTextLength.toLocaleString('en-US')} 字上限` })
  }
  if (stats.jsonBytes > limits.maxJsonBytes) {
    issues.push({ code: 'JSON_TOO_LARGE', message: '內容結構超過 256 KiB 上限，請拆分內容或減少格式' })
  }
  if (stats.depth > limits.maxDepth) {
    issues.push({ code: 'TOO_DEEP', message: `清單層數過深（上限 ${limits.maxDepth} 層結構）` })
  }
  if (stats.nodeCount > limits.maxNodes) {
    issues.push({ code: 'TOO_MANY_NODES', message: `段落與格式數量超過 ${limits.maxNodes.toLocaleString('en-US')} 個上限` })
  }
  const images = doc.content.flatMap(function collect(block): Array<{ alt: string; caption?: string }> {
    if (block.type === 'mediaImage') return [block.attrs]
    if (block.type === 'bulletList' || block.type === 'orderedList') return block.content.flatMap((item) => item.content.flatMap(collect))
    return []
  })
  if (images.some((image) => !image.alt)) {
    issues.push({ code: 'IMAGE_ALT_MISSING', message: '有圖片尚未填寫替代文字（說明圖片內容，供讀屏軟體使用）' })
  }
  if (images.some((image) => charLength(image.alt) > limits.maxAltLength || charLength(image.caption ?? '') > limits.maxCaptionLength)) {
    issues.push({ code: 'IMAGE_TEXT_TOO_LONG', message: `圖片替代文字與說明各限 ${limits.maxAltLength} 字` })
  }
  return issues
}

/* ---------- 純文字（比對差異用） ---------- */

function inlineText(content: RichTextInline[] | undefined): string {
  return (content ?? [])
    .map((node) => {
      if (node.type === 'hardBreak') return '\n'
      const link = node.marks?.find((mark) => mark.type === 'link')
      return link && link.type === 'link' ? `${node.text}（${link.attrs.href}）` : node.text
    })
    .join('')
}

function blockLines(block: RichTextBlock, indent: string): string[] {
  switch (block.type) {
    case 'paragraph':
      return [indent + inlineText(block.content)]
    case 'heading':
      return [`${indent}${block.attrs.level === 2 ? '## ' : '### '}${inlineText(block.content)}`]
    case 'mediaImage':
      return [`${indent}［圖片：${block.attrs.alt || '未填替代文字'}${block.attrs.caption ? `／${block.attrs.caption}` : ''}］`]
    case 'bulletList':
    case 'orderedList': {
      const start = block.type === 'orderedList' ? (block.attrs?.start ?? 1) : 1
      return block.content.flatMap((item, index) => {
        const bullet = block.type === 'orderedList' ? `${start + index}. ` : '• '
        const [first, ...rest] = item.content.flatMap((child) => blockLines(child, `${indent}  `))
        return [`${indent}${bullet}${(first ?? '').trimStart()}`, ...rest]
      })
    }
  }
}

/** 長文轉成可比對的純文字：一個區塊一行，標題以 ## 標示，清單保留符號 */
export function richTextToPlainText(doc: RichTextDoc): string {
  return doc.content.flatMap((block) => blockLines(block, '')).join('\n')
}
