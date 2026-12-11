import RichText from '../../lib/rich-text/RichText'
import { hasRichTextContent } from '../../lib/rich-text/parse'
import type { RichTextDoc } from '../../lib/public-content/types'

/** 示範資料標籤 */
export function DemoTag() {
  return (
    <span className="inline-flex items-center rounded-[2px] border border-line-strong px-1.5 py-0.5 text-sm leading-none tracking-[0.1em] text-ink-muted">
      示範
    </span>
  )
}

export function SpecialDateNote({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-[0.9375rem] text-vermilion ${className}`}>
      <span aria-hidden="true" className="size-1.5 bg-vermilion" />
      僅於特定日期辦理
    </span>
  )
}

export function EventStatus({ upcoming }: { upcoming: boolean }) {
  return upcoming ? (
    <span className="inline-flex items-center gap-2 text-[0.9375rem] text-vermilion">
      <span aria-hidden="true" className="size-1.5 bg-vermilion" />
      即將舉行
    </span>
  ) : (
    <span className="inline-flex items-center gap-2 text-[0.9375rem] text-ink-muted">
      <span aria-hidden="true" className="size-1.5 bg-line-strong" />
      已結束
    </span>
  )
}

/** 神明介紹：只顯示經宮方確認並發布的內容；沒有時請洽本宮（未審閱的草稿不會出現在公開資料） */
export function DeityDescription({ description, lead = false }: { description: RichTextDoc | null; lead?: boolean }) {
  if (description && hasRichTextContent(description)) {
    // lead：主祀神明的介紹，字稍大、顏色較深；陪祀、護法維持一般內文
    return lead ? (
      <RichText doc={description} tone="ink" className="space-y-3 text-[1.125rem]" />
    ) : (
      <RichText doc={description} className="space-y-2" />
    )
  }
  return <p className="text-ink-muted">詳細介紹請洽本宮</p>
}
