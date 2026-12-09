import { toSafeLink, type SafeLink } from './links'

/*
 * 把 API 傳來的長文 JSON（Tiptap 格式）整理成只含 allowlist 節點的樹，renderer 只處理這份結果。
 * allowlist（與後端 validator、後台編輯器一致）：
 *   節點 doc、paragraph、heading{level:2|3}、text、bulletList、orderedList{start?}、listItem、hardBreak、
 *        mediaImage{mediaId, alt, caption?}
 *   marks bold、italic、link{href}
 * 規則：未知節點（含其子節點）不輸出；未知 mark 忽略；危險連結只保留文字；其他 attrs 一律不讀。
 * 深度與節點數另設上限，異常資料不會造成過深遞迴或卡住畫面。
 */

export const RICH_TEXT_LIMITS = {
  /** 與後端相同：巢狀深度上限 */
  maxDepth: 12,
  /** 與後端相同：節點總數上限 */
  maxNodes: 5000,
  /** 圖片 alt、caption 長度上限 */
  maxAltLength: 200,
} as const

export interface TextLeaf {
  type: 'text'
  text: string
  bold: boolean
  italic: boolean
  link: SafeLink | null
}

export interface HardBreak {
  type: 'hardBreak'
}

export type InlineNode = TextLeaf | HardBreak

export interface ParagraphBlock {
  type: 'paragraph'
  content: InlineNode[]
}

export interface HeadingBlock {
  type: 'heading'
  level: 2 | 3
  content: InlineNode[]
}

export interface ListItemBlock {
  type: 'listItem'
  content: Block[]
}

export interface BulletListBlock {
  type: 'bulletList'
  items: ListItemBlock[]
}

export interface OrderedListBlock {
  type: 'orderedList'
  start: number | null
  items: ListItemBlock[]
}

export interface MediaImageBlock {
  type: 'mediaImage'
  mediaId: string
  alt: string
  caption: string | null
}

export type Block = ParagraphBlock | HeadingBlock | BulletListBlock | OrderedListBlock | MediaImageBlock

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_ORDERED_START = 100_000

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function childrenOf(node: JsonRecord): unknown[] {
  return Array.isArray(node.content) ? node.content : []
}

function attrsOf(node: JsonRecord): JsonRecord {
  return isRecord(node.attrs) ? node.attrs : {}
}

function shortText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, RICH_TEXT_LIMITS.maxAltLength)
}

/** 解析過程共用的計數，超過節點上限後停止輸出 */
interface ParseState {
  nodes: number
}

function take(state: ParseState): boolean {
  state.nodes += 1
  return state.nodes <= RICH_TEXT_LIMITS.maxNodes
}

function parseMarks(value: unknown): Pick<TextLeaf, 'bold' | 'italic' | 'link'> {
  const result: Pick<TextLeaf, 'bold' | 'italic' | 'link'> = { bold: false, italic: false, link: null }
  if (!Array.isArray(value)) return result
  for (const mark of value) {
    if (!isRecord(mark)) continue
    if (mark.type === 'bold') result.bold = true
    else if (mark.type === 'italic') result.italic = true
    else if (mark.type === 'link') result.link = toSafeLink(attrsOf(mark).href)
  }
  return result
}

function parseInline(nodes: unknown[], state: ParseState): InlineNode[] {
  const result: InlineNode[] = []
  for (const node of nodes) {
    if (!isRecord(node) || !take(state)) continue
    if (node.type === 'text') {
      if (typeof node.text !== 'string' || node.text === '') continue
      result.push({ type: 'text', text: node.text, ...parseMarks(node.marks) })
    } else if (node.type === 'hardBreak') {
      result.push({ type: 'hardBreak' })
    }
    // 其他行內節點不在 allowlist，不輸出
  }
  return result
}

function parseListItems(nodes: unknown[], depth: number, state: ParseState): ListItemBlock[] {
  const items: ListItemBlock[] = []
  for (const node of nodes) {
    if (!isRecord(node) || node.type !== 'listItem' || !take(state)) continue
    items.push({ type: 'listItem', content: parseBlocks(childrenOf(node), depth + 1, state) })
  }
  return items
}

function parseBlock(node: JsonRecord, depth: number, state: ParseState): Block | null {
  switch (node.type) {
    case 'paragraph':
      return { type: 'paragraph', content: parseInline(childrenOf(node), state) }
    case 'heading': {
      const level = attrsOf(node).level
      // 只允許 h2、h3；其他層級視為未知節點
      if (level !== 2 && level !== 3) return null
      return { type: 'heading', level, content: parseInline(childrenOf(node), state) }
    }
    case 'bulletList':
      return { type: 'bulletList', items: parseListItems(childrenOf(node), depth, state) }
    case 'orderedList': {
      const start = attrsOf(node).start
      const validStart = typeof start === 'number' && Number.isInteger(start) && start >= 1 && start <= MAX_ORDERED_START
      return { type: 'orderedList', start: validStart && start !== 1 ? start : null, items: parseListItems(childrenOf(node), depth, state) }
    }
    case 'mediaImage': {
      const attrs = attrsOf(node)
      if (typeof attrs.mediaId !== 'string' || !UUID.test(attrs.mediaId)) return null
      return { type: 'mediaImage', mediaId: attrs.mediaId.toLowerCase(), alt: shortText(attrs.alt) ?? '', caption: shortText(attrs.caption) }
    }
    default:
      return null
  }
}

function parseBlocks(nodes: unknown[], depth: number, state: ParseState): Block[] {
  if (depth > RICH_TEXT_LIMITS.maxDepth) return []
  const blocks: Block[] = []
  for (const node of nodes) {
    if (!isRecord(node) || !take(state)) continue
    const block = parseBlock(node, depth, state)
    if (block) blocks.push(block)
  }
  return blocks
}

/** 解析長文；不是 doc 節點（例如 null、字串、其他物件）時回空陣列 */
export function parseRichText(input: unknown): Block[] {
  if (!isRecord(input) || input.type !== 'doc') return []
  return parseBlocks(childrenOf(input), 1, { nodes: 1 })
}

function inlineText(content: InlineNode[]): string {
  return content.map((node) => (node.type === 'text' ? node.text : ' ')).join('')
}

function blockText(block: Block): string {
  switch (block.type) {
    case 'paragraph':
    case 'heading':
      return inlineText(block.content)
    case 'bulletList':
    case 'orderedList':
      return block.items.map((item) => item.content.map(blockText).join(' ')).join(' ')
    case 'mediaImage':
      return ''
  }
}

/** 長文的純文字（meta description 等衍生用途）；連續空白收成一個 */
export function richTextToPlainText(input: unknown): string {
  return parseRichText(input).map(blockText).join(' ').replace(/\s+/g, ' ').trim()
}

/** 長文是否有可顯示的內容（空白段落不算） */
export function hasRichTextContent(input: unknown): boolean {
  return parseRichText(input).some((block) => block.type === 'mediaImage' || blockText(block).trim() !== '')
}
