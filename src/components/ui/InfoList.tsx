import type { ReactNode } from 'react'

export interface InfoItem {
  label: string
  value: ReactNode
}

interface Props {
  items: InfoItem[]
  className?: string
}

/** 條列資訊（dt / dd），用細線分隔 */
export default function InfoList({ items, className = '' }: Props) {
  return (
    <dl className={`border-t border-line ${className}`}>
      {items.map((item) => (
        <div key={item.label} className="grid grid-cols-[5.5rem_1fr] gap-4 border-b border-line py-4 sm:grid-cols-[7.5rem_1fr]">
          <dt className="text-ink-muted">{item.label}</dt>
          <dd className="min-w-0">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** 未確認資訊的統一顯示 */
export function Pending({ children }: { children: ReactNode }) {
  return <span className="text-ink-muted">{children}</span>
}
