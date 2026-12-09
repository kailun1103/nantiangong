import { isAllowedRichTextHref } from './links'

/*
 * 長文（Tiptap JSON）allowlist validator。編輯器與官網 renderer 依同一份規則實作：
 *   節點 doc、paragraph、heading{level:2|3}、text、bulletList、orderedList{start?}、listItem、hardBreak、
 *        mediaImage{mediaId(uuid), alt≤200, caption?≤200}
 *   marks bold、italic、link{href}
 * 其他節點、marks、attrs 一律拒絕。上限：純文字 20,000 字、JSON 256 KiB、深度 12、節點 5,000。
 */

export const RICH_TEXT_LIMITS = {
  maxPlainTextLength: 20_000,
  maxJsonBytes: 256 * 1024,
  maxDepth: 12,
  maxNodes: 5_000,
  maxAltLength: 200,
  maxCaptionLength: 200,
  maxOrderedListStart: 100_000,
} as const

export type RichTextMark = { type: 'bold' } | { type: 'italic' } | { type: 'link'; attrs: { href: string } }

export interface RichTextTextNode {
  type: 'text'
  text: string
  marks?: RichTextMark[]
}

export interface RichTextHardBreakNode {
  type: 'hardBreak'
}

export type RichTextInlineNode = RichTextTextNode | RichTextHardBreakNode

export interface RichTextParagraphNode {
  type: 'paragraph'
  content?: RichTextInlineNode[]
}

export interface RichTextHeadingNode {
  type: 'heading'
  attrs: { level: 2 | 3 }
  content?: RichTextInlineNode[]
}

export interface RichTextListItemNode {
  type: 'listItem'
  content: RichTextBlockNode[]
}

export interface RichTextBulletListNode {
  type: 'bulletList'
  content: RichTextListItemNode[]
}

export interface RichTextOrderedListNode {
  type: 'orderedList'
  attrs?: { start?: number }
  content: RichTextListItemNode[]
}

export interface RichTextMediaImageNode {
  type: 'mediaImage'
  attrs: { mediaId: string; alt: string; caption?: string | null }
}

export type RichTextBlockNode =
  | RichTextParagraphNode
  | RichTextHeadingNode
  | RichTextBulletListNode
  | RichTextOrderedListNode
  | RichTextMediaImageNode

export interface RichTextDoc {
  type: 'doc'
  content: RichTextBlockNode[]
}

// 長文內的圖片位置；path 例：content.2 或 content.1.content.0.content.1
export interface RichTextMediaUsage {
  mediaId: string
  alt: string
  path: string
}

export type RichTextValidationResult =
  | { ok: true; doc: RichTextDoc; plainTextLength: number; media: RichTextMediaUsage[] }
  | { ok: false; errors: string[] }

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BLOCK_TYPES = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'mediaImage'])
const MAX_ERRORS = 10

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 以 Unicode 字元計算（中文、emoji 各算一字）
function countCodePoints(text: string): number {
  return Array.from(text).length
}

// 驗證並回傳只含 allowlist 欄位的新物件；任何不合規則處都列在 errors（最多 10 則）
export function validateRichText(value: unknown): RichTextValidationResult {
  let serialized: string | undefined
  try {
    serialized = JSON.stringify(value)
  } catch {
    return { ok: false, errors: ['長文格式不正確'] }
  }
  if (serialized === undefined) return { ok: false, errors: ['長文格式不正確'] }
  if (Buffer.byteLength(serialized, 'utf8') > RICH_TEXT_LIMITS.maxJsonBytes) {
    return { ok: false, errors: ['長文內容過大（上限 256 KiB）'] }
  }
  const walker = new RichTextWalker()
  const doc = walker.doc(value)
  if (walker.errors.length > 0 || doc === undefined) return { ok: false, errors: walker.errors }
  if (walker.plainTextLength > RICH_TEXT_LIMITS.maxPlainTextLength) {
    return { ok: false, errors: [`長文文字超過 ${RICH_TEXT_LIMITS.maxPlainTextLength.toLocaleString('en-US')} 字`] }
  }
  return { ok: true, doc, plainTextLength: walker.plainTextLength, media: walker.media }
}

class RichTextWalker {
  readonly errors: string[] = []
  readonly media: RichTextMediaUsage[] = []
  plainTextLength = 0
  private nodeCount = 0
  private tooManyNodes = false

  doc(value: unknown): RichTextDoc | undefined {
    if (!isRecord(value) || value.type !== 'doc') {
      this.fail('', '長文必須是 doc 節點')
      return undefined
    }
    if (!this.onlyKeys(value, ['type', 'content'], 'doc')) return undefined
    this.countNode()
    const content = value.content === undefined ? [] : value.content
    if (!Array.isArray(content)) {
      this.fail('content', 'doc 的 content 必須是陣列')
      return undefined
    }
    const blocks = this.blocks(content, 'content', 2)
    return { type: 'doc', content: blocks }
  }

  private blocks(items: readonly unknown[], path: string, depth: number): RichTextBlockNode[] {
    const result: RichTextBlockNode[] = []
    items.forEach((item, index) => {
      const block = this.block(item, `${path}.${index}`, depth)
      if (block !== undefined) result.push(block)
    })
    return result
  }

  private block(value: unknown, path: string, depth: number): RichTextBlockNode | undefined {
    if (!this.enter(depth, path)) return undefined
    if (!isRecord(value) || typeof value.type !== 'string') {
      this.fail(path, '節點格式不正確')
      return undefined
    }
    if (!BLOCK_TYPES.has(value.type)) {
      this.fail(path, `不允許的區塊節點：${describeType(value.type)}`)
      return undefined
    }
    switch (value.type) {
      case 'paragraph': {
        if (!this.onlyKeys(value, ['type', 'content', 'attrs'], path) || !this.noAttrs(value, path)) return undefined
        const content = this.inlineContent(value, path, depth)
        return content === undefined ? undefined : content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }
      }
      case 'heading': {
        if (!this.onlyKeys(value, ['type', 'content', 'attrs'], path)) return undefined
        const attrs = value.attrs
        if (!isRecord(attrs) || !this.onlyKeys(attrs, ['level'], `${path}.attrs`) || (attrs.level !== 2 && attrs.level !== 3)) {
          this.fail(`${path}.attrs`, '標題層級只能是 2 或 3')
          return undefined
        }
        const content = this.inlineContent(value, path, depth)
        if (content === undefined) return undefined
        const level: 2 | 3 = attrs.level === 2 ? 2 : 3
        return content.length > 0 ? { type: 'heading', attrs: { level }, content } : { type: 'heading', attrs: { level } }
      }
      case 'bulletList': {
        if (!this.onlyKeys(value, ['type', 'content', 'attrs'], path) || !this.noAttrs(value, path)) return undefined
        const items = this.listItems(value, path, depth)
        return items === undefined ? undefined : { type: 'bulletList', content: items }
      }
      case 'orderedList': {
        if (!this.onlyKeys(value, ['type', 'content', 'attrs'], path)) return undefined
        const start = this.orderedListStart(value.attrs, `${path}.attrs`)
        if (start === null) return undefined
        const items = this.listItems(value, path, depth)
        if (items === undefined) return undefined
        return start === undefined ? { type: 'orderedList', content: items } : { type: 'orderedList', attrs: { start }, content: items }
      }
      default:
        return this.mediaImage(value, path)
    }
  }

  // undefined：未指定；null：格式錯誤
  private orderedListStart(attrs: unknown, path: string): number | undefined | null {
    if (attrs === undefined) return undefined
    if (!isRecord(attrs) || !this.onlyKeys(attrs, ['start'], path)) {
      if (!isRecord(attrs)) this.fail(path, 'attrs 必須是物件')
      return null
    }
    if (attrs.start === undefined) return undefined
    const start = attrs.start
    if (typeof start !== 'number' || !Number.isInteger(start) || start < 0 || start > RICH_TEXT_LIMITS.maxOrderedListStart) {
      this.fail(path, '編號清單的起始值必須是 0 以上的整數')
      return null
    }
    return start
  }

  private mediaImage(value: JsonRecord, path: string): RichTextMediaImageNode | undefined {
    if (!this.onlyKeys(value, ['type', 'attrs'], path)) return undefined
    const attrs = value.attrs
    if (!isRecord(attrs) || !this.onlyKeys(attrs, ['mediaId', 'alt', 'caption'], `${path}.attrs`)) {
      if (!isRecord(attrs)) this.fail(`${path}.attrs`, '圖片缺少 attrs')
      return undefined
    }
    const { mediaId, alt, caption } = attrs
    if (typeof mediaId !== 'string' || !UUID_PATTERN.test(mediaId)) {
      this.fail(`${path}.attrs.mediaId`, '圖片必須從媒體庫選取')
      return undefined
    }
    if (typeof alt !== 'string' || countCodePoints(alt) > RICH_TEXT_LIMITS.maxAltLength) {
      this.fail(`${path}.attrs.alt`, `圖片替代文字必須是 ${RICH_TEXT_LIMITS.maxAltLength} 字以內的文字`)
      return undefined
    }
    if (caption !== undefined && caption !== null && (typeof caption !== 'string' || countCodePoints(caption) > RICH_TEXT_LIMITS.maxCaptionLength)) {
      this.fail(`${path}.attrs.caption`, `圖片說明必須是 ${RICH_TEXT_LIMITS.maxCaptionLength} 字以內的文字`)
      return undefined
    }
    const normalizedId = mediaId.toLowerCase()
    this.media.push({ mediaId: normalizedId, alt, path })
    this.plainTextLength += countCodePoints(alt) + (typeof caption === 'string' ? countCodePoints(caption) : 0)
    const nextAttrs: RichTextMediaImageNode['attrs'] =
      typeof caption === 'string' ? { mediaId: normalizedId, alt, caption } : { mediaId: normalizedId, alt }
    return { type: 'mediaImage', attrs: nextAttrs }
  }

  private listItems(value: JsonRecord, path: string, depth: number): RichTextListItemNode[] | undefined {
    const content = value.content
    if (!Array.isArray(content) || content.length === 0) {
      this.fail(path, '清單至少要有一個項目')
      return undefined
    }
    const items: RichTextListItemNode[] = []
    content.forEach((item, index) => {
      const itemPath = `${path}.content.${index}`
      if (!this.enter(depth + 1, itemPath)) return
      if (!isRecord(item) || item.type !== 'listItem') {
        this.fail(itemPath, '清單內只能放清單項目')
        return
      }
      if (!this.onlyKeys(item, ['type', 'content', 'attrs'], itemPath) || !this.noAttrs(item, itemPath)) return
      const children = item.content
      if (!Array.isArray(children) || children.length === 0) {
        this.fail(itemPath, '清單項目不可為空')
        return
      }
      items.push({ type: 'listItem', content: this.blocks(children, `${itemPath}.content`, depth + 2) })
    })
    return items
  }

  private inlineContent(value: JsonRecord, path: string, depth: number): RichTextInlineNode[] | undefined {
    if (value.content === undefined) return []
    if (!Array.isArray(value.content)) {
      this.fail(path, 'content 必須是陣列')
      return undefined
    }
    const result: RichTextInlineNode[] = []
    value.content.forEach((item, index) => {
      const node = this.inline(item, `${path}.content.${index}`, depth + 1)
      if (node !== undefined) result.push(node)
    })
    return result
  }

  private inline(value: unknown, path: string, depth: number): RichTextInlineNode | undefined {
    if (!this.enter(depth, path)) return undefined
    if (!isRecord(value) || typeof value.type !== 'string') {
      this.fail(path, '節點格式不正確')
      return undefined
    }
    if (value.type === 'hardBreak') {
      if (!this.onlyKeys(value, ['type', 'attrs'], path) || !this.noAttrs(value, path)) return undefined
      return { type: 'hardBreak' }
    }
    if (value.type !== 'text') {
      this.fail(path, `不允許的行內節點：${describeType(value.type)}`)
      return undefined
    }
    if (!this.onlyKeys(value, ['type', 'text', 'marks'], path)) return undefined
    if (typeof value.text !== 'string' || value.text.length === 0) {
      this.fail(path, '文字節點不可為空')
      return undefined
    }
    this.plainTextLength += countCodePoints(value.text)
    if (value.marks === undefined) return { type: 'text', text: value.text }
    const marks = this.marks(value.marks, `${path}.marks`)
    if (marks === undefined) return undefined
    return marks.length > 0 ? { type: 'text', text: value.text, marks } : { type: 'text', text: value.text }
  }

  private marks(value: unknown, path: string): RichTextMark[] | undefined {
    if (!Array.isArray(value)) {
      this.fail(path, 'marks 必須是陣列')
      return undefined
    }
    const result: RichTextMark[] = []
    const seen = new Set<string>()
    for (const [index, mark] of value.entries()) {
      const markPath = `${path}.${index}`
      if (!isRecord(mark) || typeof mark.type !== 'string') {
        this.fail(markPath, '格式標記不正確')
        return undefined
      }
      if (seen.has(mark.type)) {
        this.fail(markPath, '格式標記重複')
        return undefined
      }
      seen.add(mark.type)
      if (mark.type === 'bold' || mark.type === 'italic') {
        if (!this.onlyKeys(mark, ['type', 'attrs'], markPath) || !this.noAttrs(mark, markPath)) return undefined
        result.push({ type: mark.type })
        continue
      }
      if (mark.type !== 'link') {
        this.fail(markPath, `不允許的格式：${describeType(mark.type)}`)
        return undefined
      }
      if (!this.onlyKeys(mark, ['type', 'attrs'], markPath)) return undefined
      const attrs = mark.attrs
      if (!isRecord(attrs) || !this.onlyKeys(attrs, ['href'], `${markPath}.attrs`)) {
        if (!isRecord(attrs)) this.fail(`${markPath}.attrs`, '連結缺少網址')
        return undefined
      }
      if (typeof attrs.href !== 'string' || !isAllowedRichTextHref(attrs.href)) {
        this.fail(`${markPath}.attrs.href`, '連結只接受 https、http、mailto、tel 或站內路徑')
        return undefined
      }
      result.push({ type: 'link', attrs: { href: attrs.href } })
    }
    return result
  }

  private enter(depth: number, path: string): boolean {
    if (depth > RICH_TEXT_LIMITS.maxDepth) {
      this.fail(path, `長文巢狀層數超過 ${RICH_TEXT_LIMITS.maxDepth} 層`)
      return false
    }
    return this.countNode()
  }

  private countNode(): boolean {
    this.nodeCount += 1
    if (this.nodeCount > RICH_TEXT_LIMITS.maxNodes) {
      if (!this.tooManyNodes) {
        this.tooManyNodes = true
        this.fail('', `長文節點超過 ${RICH_TEXT_LIMITS.maxNodes.toLocaleString('en-US')} 個`)
      }
      return false
    }
    return true
  }

  // 只接受空的 attrs 物件（編輯器有時輸出 attrs: {}）
  private noAttrs(value: JsonRecord, path: string): boolean {
    if (value.attrs === undefined) return true
    if (isRecord(value.attrs) && Object.keys(value.attrs).length === 0) return true
    this.fail(`${path}.attrs`, '此節點不接受 attrs')
    return false
  }

  private onlyKeys(value: JsonRecord, allowed: readonly string[], path: string): boolean {
    const extra = Object.keys(value).filter((key) => !allowed.includes(key))
    if (extra.length === 0) return true
    this.fail(path, `不允許的屬性：${extra.slice(0, 3).join('、')}`)
    return false
  }

  private fail(path: string, message: string): void {
    if (this.errors.length >= MAX_ERRORS) return
    this.errors.push(path === '' ? message : `${message}（位置 ${path}）`)
  }
}

function describeType(type: string): string {
  return type.length > 40 ? `${type.slice(0, 40)}…` : type
}

// 長文的純文字（SEO 描述衍生、搜尋用）；段落之間以空白分隔
export function richTextToPlainText(doc: RichTextDoc): string {
  const parts: string[] = []
  const visitInline = (nodes: readonly RichTextInlineNode[] | undefined): string =>
    (nodes ?? []).map((node) => (node.type === 'text' ? node.text : ' ')).join('')
  const visitBlocks = (blocks: readonly RichTextBlockNode[]): void => {
    for (const block of blocks) {
      if (block.type === 'paragraph' || block.type === 'heading') parts.push(visitInline(block.content))
      else if (block.type === 'bulletList' || block.type === 'orderedList') {
        for (const item of block.content) visitBlocks(item.content)
      }
    }
  }
  visitBlocks(doc.content)
  return parts
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(' ')
}

// 有沒有實際內容（文字或圖片）；空段落不算
export function hasRichTextContent(doc: RichTextDoc | null): boolean {
  if (doc === null) return false
  if (richTextToPlainText(doc).length > 0) return true
  const hasImage = (blocks: readonly RichTextBlockNode[]): boolean =>
    blocks.some(
      (block) =>
        block.type === 'mediaImage' ||
        ((block.type === 'bulletList' || block.type === 'orderedList') && block.content.some((item) => hasImage(item.content))),
    )
  return hasImage(doc.content)
}

// 由純文字段落建立長文（seed 用）
export function richTextFromParagraphs(paragraphs: readonly string[]): RichTextDoc {
  return {
    type: 'doc',
    content: paragraphs.map((text) => (text.length > 0 ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' })),
  }
}
