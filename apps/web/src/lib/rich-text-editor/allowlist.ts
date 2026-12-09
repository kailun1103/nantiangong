/*
 * 後台長文編輯器的 allowlist（與後端 validator、官網 renderer 相同的規則）：
 * - 節點：doc、paragraph、heading{level:2|3}、text、bulletList、orderedList{start?}、listItem、hardBreak、
 *   mediaImage{mediaId, alt, caption?}
 * - 標記：bold、italic、link{href}
 * 其他節點、標記與屬性一律不輸出；前端只是提示，最後以後端驗證為準。
 */

export const RICH_TEXT_LIMITS = {
  /** 純文字字數上限 */
  maxTextLength: 20_000,
  /** JSON 大小上限（位元組） */
  maxJsonBytes: 256 * 1024,
  maxDepth: 12,
  maxNodes: 5_000,
  maxAltLength: 200,
  maxCaptionLength: 200,
  maxHrefLength: 2_048,
} as const

export const HEADING_LEVELS = [2, 3] as const
export type HeadingLevel = (typeof HEADING_LEVELS)[number]

export type RichTextMark = { type: 'bold' } | { type: 'italic' } | { type: 'link'; attrs: { href: string } }

export interface RichTextText {
  type: 'text'
  text: string
  marks?: RichTextMark[]
}

export interface RichTextHardBreak {
  type: 'hardBreak'
}

export type RichTextInline = RichTextText | RichTextHardBreak

export interface RichTextParagraph {
  type: 'paragraph'
  content?: RichTextInline[]
}

export interface RichTextHeading {
  type: 'heading'
  attrs: { level: HeadingLevel }
  content?: RichTextInline[]
}

export interface RichTextListItem {
  type: 'listItem'
  content: RichTextBlock[]
}

export interface RichTextBulletList {
  type: 'bulletList'
  content: RichTextListItem[]
}

export interface RichTextOrderedList {
  type: 'orderedList'
  attrs?: { start: number }
  content: RichTextListItem[]
}

export interface MediaImageAttrs {
  mediaId: string
  alt: string
  caption?: string
}

export interface RichTextMediaImage {
  type: 'mediaImage'
  attrs: MediaImageAttrs
}

export type RichTextBlock = RichTextParagraph | RichTextHeading | RichTextBulletList | RichTextOrderedList | RichTextMediaImage

export interface RichTextDoc {
  type: 'doc'
  content: RichTextBlock[]
}

/** 空白文件（一個空段落），新內容的長文預設值 */
export function emptyRichTextDoc(): RichTextDoc {
  return { type: 'doc', content: [{ type: 'paragraph' }] }
}

const ALLOWED_PROTOCOLS = new Set(['https:', 'http:', 'mailto:', 'tel:'])
// //example.com 與 /\example.com 會被瀏覽器當成協定相對網址
const PROTOCOL_RELATIVE = /^\/[/\\]/

/** 含 tab、換行等控制字元的網址會被瀏覽器剝除後變成其他網址，一律拒絕 */
function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/** 連結是否可用：https:、http:、mailto:、tel: 或以單一 / 開頭的站內路徑 */
export function isAllowedHref(raw: string): boolean {
  const href = raw.trim()
  if (!href || href !== raw || href.length > RICH_TEXT_LIMITS.maxHrefLength || hasControlChars(href)) return false
  if (href.startsWith('/')) return !PROTOCOL_RELATIVE.test(href)
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return false
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) return false
  if (url.protocol === 'https:' || url.protocol === 'http:') return Boolean(url.hostname)
  // mailto:、tel: 後面必須有內容
  return href.length > url.protocol.length
}

/** 連結欄位的錯誤說明；可用時回 null */
export function describeHrefProblem(raw: string): string | null {
  const href = raw.trim()
  if (!href) return '請輸入連結網址'
  if (href.length > RICH_TEXT_LIMITS.maxHrefLength) return `網址請在 ${RICH_TEXT_LIMITS.maxHrefLength} 字以內`
  if (isAllowedHref(href)) return null
  if (href.startsWith('/')) return '站內路徑請以單一斜線開頭，例如 /services'
  return '只接受 https://、http://、mailto:、tel: 開頭的網址，或以 / 開頭的站內路徑'
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isMediaId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** 編輯器內預覽圖片用的衍生圖網址（瀏覽器不載原檔） */
export function mediaPreviewUrl(mediaId: string, variant: 'w400' | 'w960' = 'w960'): string {
  return `/media/${encodeURIComponent(mediaId)}/${variant}`
}
