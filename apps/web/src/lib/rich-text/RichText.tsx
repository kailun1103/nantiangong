import { useState, type ReactNode } from 'react'
import { richTextImageUrl } from '../public-content/image'
import type { SafeLink } from './links'
import { parseRichText, type Block, type InlineNode, type ListItemBlock, type MediaImageBlock, type TextLeaf } from './parse'
import NewWindowHint from '../../components/ui/NewWindowHint'

/*
 * 公開長文 renderer：只把 allowlist 節點輸出成 React 元件，不使用 innerHTML。
 * 官網、預覽共用；不載入 Tiptap。
 */

interface Props {
  /** API 傳來的長文 JSON（Tiptap doc）；格式不符時不輸出任何內容 */
  doc: unknown
  className?: string
  /** 文字顏色：soft 為一般內文（預設）；ink 為較深的主要內文 */
  tone?: 'soft' | 'ink'
}

function LinkText({ link, children }: { link: SafeLink; children: ReactNode }) {
  const className = 'text-vermilion underline decoration-gold underline-offset-4 hover:decoration-vermilion'
  if (link.external) {
    return (
      <a href={link.href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
        <NewWindowHint />
      </a>
    )
  }
  return (
    <a href={link.href} className={className}>
      {children}
    </a>
  )
}

function renderText(leaf: TextLeaf): ReactNode {
  let node: ReactNode = leaf.text
  if (leaf.italic) node = <em>{node}</em>
  if (leaf.bold) node = <strong className="font-semibold text-ink">{node}</strong>
  if (leaf.link) node = <LinkText link={leaf.link}>{node}</LinkText>
  return node
}

function renderInline(content: InlineNode[]): ReactNode[] {
  return content.map((node, index) => (node.type === 'hardBreak' ? <br key={index} /> : <span key={index}>{renderText(node)}</span>))
}

/** 長文圖片：沒有尺寸資訊，以 w960 衍生圖顯示；載入失敗顯示替代文字，不留下破圖 */
function RichTextImage({ block }: { block: MediaImageBlock }) {
  const [failed, setFailed] = useState(false)
  return (
    <figure className="my-8">
      {failed ? (
        <div role="img" aria-label={`${block.alt || '圖片'}（暫時無法顯示）`} className="placeholder relative aspect-[16/10] w-full">
          <span className="absolute bottom-4 left-4 text-[0.8125rem] tracking-[0.12em] text-ink-muted">圖片暫時無法顯示</span>
        </div>
      ) : (
        <img
          src={richTextImageUrl(block.mediaId)}
          alt={block.alt}
          loading="lazy"
          decoding="async"
          className="h-auto w-full bg-paper-3"
          onError={() => setFailed(true)}
        />
      )}
      {block.caption && <figcaption className="mt-3 text-[0.9375rem] text-ink-muted">{block.caption}</figcaption>}
    </figure>
  )
}

function renderListItems(items: ListItemBlock[]): ReactNode[] {
  return items.map((item, index) => (
    <li key={index} className="pl-1 [&>p]:mt-0">
      {renderBlocks(item.content)}
    </li>
  ))
}

function renderBlock(block: Block, key: number): ReactNode {
  switch (block.type) {
    case 'paragraph':
      // 空段落保留行距，作者用來分隔段落
      return block.content.length ? <p key={key}>{renderInline(block.content)}</p> : <p key={key} aria-hidden="true">&nbsp;</p>
    case 'heading':
      return block.level === 2 ? (
        <h2 key={key} className="pt-4 text-[clamp(1.375rem,2.6vw,1.75rem)] tracking-[0.1em] text-ink">
          {renderInline(block.content)}
        </h2>
      ) : (
        <h3 key={key} className="pt-2 text-xl tracking-[0.08em] text-ink">
          {renderInline(block.content)}
        </h3>
      )
    case 'bulletList':
      return (
        <ul key={key} className="list-disc space-y-2 pl-6 marker:text-vermilion">
          {renderListItems(block.items)}
        </ul>
      )
    case 'orderedList':
      return (
        <ol key={key} start={block.start ?? undefined} className="list-decimal space-y-2 pl-6 marker:text-ink-muted">
          {renderListItems(block.items)}
        </ol>
      )
    case 'mediaImage':
      return <RichTextImage key={key} block={block} />
  }
}

function renderBlocks(blocks: Block[]): ReactNode[] {
  return blocks.map(renderBlock)
}

/**
 * 文件最後的空段落不輸出：後台編輯器會在最後一個區塊是清單、標題或圖片時自動補一個空段落，
 * 舊資料可能把它存了下來（現在存檔時已去掉，見 normalizeRichTextDoc）。中間的空段落是作者刻意留的空行，照常保留。
 */
function withoutTrailingEmptyParagraphs(blocks: Block[]): Block[] {
  let end = blocks.length
  while (end > 0) {
    const last = blocks[end - 1]
    if (last.type !== 'paragraph' || last.content.length > 0) break
    end -= 1
  }
  return end === blocks.length ? blocks : blocks.slice(0, end)
}

export default function RichText({ doc, className = '', tone = 'soft' }: Props) {
  const blocks = withoutTrailingEmptyParagraphs(parseRichText(doc))
  if (!blocks.length) return null
  // wrap-anywhere：長串數字或網址也能斷行，並縮小最小內容寬度；放在手機版單欄 grid 時不會把整欄撐得比螢幕寬
  const classes = ['space-y-4 leading-relaxed wrap-anywhere', tone === 'ink' ? 'text-ink' : 'text-ink-soft', className].filter(Boolean).join(' ')
  return <div className={classes}>{renderBlocks(blocks)}</div>
}
