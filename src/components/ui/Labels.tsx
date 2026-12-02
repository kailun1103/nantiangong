import { siteConfig } from '../../data/site'
import type { Deity } from '../../data/types'
import Expandable from './Expandable'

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

/** 神明介紹：已確認 → 直接顯示；只有草稿 → 可展開並標示待審閱；都沒有 → 請洽本宮 */
export function DeityDescription({ deity }: { deity: Deity }) {
  if (deity.summary) return <p className="text-ink-soft">{deity.summary}</p>
  if (deity.draft && siteConfig.showDraftDescriptions) {
    return (
      <Expandable label="一般性介紹">
        <p className="text-ink-soft">{deity.draft}</p>
        <p className="mt-2 text-sm text-ink-muted">此為一般性介紹草稿，尚待本宮審閱確認。</p>
      </Expandable>
    )
  }
  return <p className="text-ink-muted">詳細介紹請洽本宮</p>
}
