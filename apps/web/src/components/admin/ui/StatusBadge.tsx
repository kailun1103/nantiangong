import type { ReactNode } from 'react'

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'muted'

/* 文字與底色對比皆達 WCAG AA（4.5:1 以上） */
const TONES: Record<StatusTone, { badge: string; dot: string }> = {
  neutral: { badge: 'border-line-strong bg-paper text-ink', dot: 'bg-ink-soft' },
  info: { badge: 'border-[#c9d6df] bg-[#eef3f6] text-[#2f5168]', dot: 'bg-[#2f5168]' },
  success: { badge: 'border-[#c4d6c7] bg-[#eef4ee] text-[#3d6b47]', dot: 'bg-[#3d6b47]' },
  warning: { badge: 'border-[#e6d2a6] bg-[#fbf3e2] text-[#7a4f0f]', dot: 'bg-[#b07a1c]' },
  danger: { badge: 'border-[#e8c3be] bg-[#fbf0ee] text-vermilion-deep', dot: 'bg-vermilion' },
  muted: { badge: 'border-line bg-paper-2 text-ink-muted', dot: 'bg-line-strong' },
}

interface Props {
  tone?: StatusTone
  /** 顯示給使用者的中文狀態名稱，不直接顯示 enum */
  children: ReactNode
  className?: string
}

/** 狀態標籤：文字＋色點，不只靠顏色辨識 */
export default function StatusBadge({ tone = 'neutral', children, className = '' }: Props) {
  const { badge, dot } = TONES[tone]
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-sm leading-6 whitespace-nowrap ${badge} ${className}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${dot}`} />
      {children}
    </span>
  )
}
