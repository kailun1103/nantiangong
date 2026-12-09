import type { ReactNode } from 'react'

interface Props {
  title?: string
  children: ReactNode
  className?: string
}

export default function Notice({ title, children, className = '' }: Props) {
  return (
    <div role="note" className={`border-l-2 border-vermilion bg-paper-2 px-5 py-4 md:px-6 md:py-5 ${className}`}>
      {title && <p className="font-medium text-ink">{title}</p>}
      <div className={title ? 'mt-1 text-ink-soft' : 'text-ink-soft'}>{children}</div>
    </div>
  )
}
