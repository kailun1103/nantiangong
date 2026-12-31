import { parseRichText, richTextToPlainText, type Block } from '../rich-text/parse'
import type { RichTextDoc } from './types'

/** 開場句、署名的字數上限；超過就當成一般內文，不放大顯示 */
const LEAD_MAX_LENGTH = 40
const SIGNATURE_MAX_LENGTH = 20

/** 署名：以破折號開頭的一行，例如「—— 阿禾道長」 */
const SIGNATURE = /^[—―─–]+\s*(\S.*)$/

export interface PriestBio {
  /** 開場句：第一段整段都是粗體時取出，放大當標題 */
  lead: string | null
  /** 去掉開場句與署名後的內文，交給 RichText 顯示 */
  body: RichTextDoc
  /** 署名（不含破折號） */
  signature: string | null
}

function paragraphText(block: Block | undefined): string {
  if (block?.type !== 'paragraph') return ''
  return block.content.map((node) => (node.type === 'text' ? node.text : ' ')).join('').replace(/\s+/g, ' ').trim()
}

/** 整段粗體且沒有連結；段落裡的空白不必是粗體 */
function isBoldParagraph(block: Block | undefined): boolean {
  if (block?.type !== 'paragraph') return false
  return block.content.every((node) => node.type === 'hardBreak' || !node.text.trim() || (node.bold && !node.link))
}

/**
 * 把道長的經歷拆成開場句、內文、署名。後台仍是同一個長文欄位，不符合格式的內容原樣留在內文，不會漏掉文字。
 */
export function splitPriestBio(doc: RichTextDoc | null): PriestBio {
  const source = (doc as { content?: unknown } | null)?.content
  const nodes: unknown[] = Array.isArray(source) ? [...source] : []
  const blockOf = (node: unknown) => parseRichText({ type: 'doc', content: [node] })[0]
  const isBlank = (node: unknown) => {
    const block = blockOf(node)
    return block?.type === 'paragraph' && !paragraphText(block)
  }
  // 頭尾的空段落沒有內容，先略過才找得到開場句與署名
  while (nodes.length && isBlank(nodes[0])) nodes.shift()
  while (nodes.length && isBlank(nodes[nodes.length - 1])) nodes.pop()

  let lead: string | null = null
  const first = blockOf(nodes[0])
  const firstText = paragraphText(first)
  if (firstText && firstText.length <= LEAD_MAX_LENGTH && isBoldParagraph(first)) {
    lead = firstText
    nodes.shift()
  }

  let signature: string | null = null
  const match = SIGNATURE.exec(paragraphText(blockOf(nodes[nodes.length - 1])))
  if (match && match[1].length <= SIGNATURE_MAX_LENGTH) {
    signature = match[1]
    nodes.pop()
  }

  return { lead, body: nodes.length ? { type: 'doc', content: nodes } : null, signature }
}

/** 首頁沒有開場句可用時的經歷摘要；畫面另以 line-clamp 收成三行，這裡只避免整篇經歷都放進首頁 */
const EXCERPT_LENGTH = 120

export function priestBioExcerpt(doc: RichTextDoc | null): string {
  const text = richTextToPlainText(doc)
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text
}
