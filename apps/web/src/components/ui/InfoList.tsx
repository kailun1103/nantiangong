import type { ReactNode } from 'react'

export interface InfoItem {
  label: string
  value: ReactNode
}

interface Props {
  items: InfoItem[]
  className?: string
  /** 標籤欄較窄：用在窄欄位、標籤都很短（兩三個字）的地方 */
  narrow?: boolean
}

/** 條列資訊（dt / dd），用細線分隔 */
export default function InfoList({ items, className = '', narrow = false }: Props) {
  const columns = narrow ? 'grid-cols-[4.5rem_1fr]' : 'grid-cols-[5.5rem_1fr] sm:grid-cols-[7.5rem_1fr]'
  return (
    <dl className={`border-t border-line ${className}`}>
      {items.map((item) => (
        <div key={item.label} className={`grid ${columns} gap-4 border-b border-line py-4`}>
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
