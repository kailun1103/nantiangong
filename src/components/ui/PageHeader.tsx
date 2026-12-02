import type { ReactNode } from 'react'
import { delay } from '../../lib/motion'

interface Props {
  title: string
  description?: ReactNode
  children?: ReactNode
}

/** 內頁標題：大標＋一句說明，不加多餘標籤 */
export default function PageHeader({ title, description, children }: Props) {
  return (
    <header className="wrap pt-12 pb-12 md:pt-20 md:pb-16 lg:pt-24">
      <h1 className="hero-rise text-[clamp(2.25rem,6vw,3.75rem)] leading-tight tracking-[0.12em]">{title}</h1>
      {description && (
        <p className="hero-rise mt-6 max-w-[38em] text-lg leading-relaxed text-ink-soft" style={delay(100)}>
          {description}
        </p>
      )}
      {children}
    </header>
  )
}
