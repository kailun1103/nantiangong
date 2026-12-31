import type { ReactNode } from 'react'
import { delay } from '../../lib/motion'

interface Props {
  title: string
  description?: ReactNode
  children?: ReactNode
  /** 標題層級；草稿預覽和其他頁面內容排在一起時用 2 */
  level?: 1 | 2
}

/** 內頁標題：大標＋一句說明，不加多餘標籤 */
export default function PageHeader({ title, description, children, level = 1 }: Props) {
  const Heading = level === 1 ? 'h1' : 'h2'

  return (
    <header className="wrap pt-10 pb-12 md:pt-15 md:pb-16">
      <Heading className="hero-rise text-[clamp(2.25rem,6vw,3.75rem)] leading-tight tracking-[0.12em]">{title}</Heading>
      {description && (
        <p className="hero-rise mt-6 max-w-[38em] text-lg leading-relaxed text-ink-soft" style={delay(100)}>
          {description}
        </p>
      )}
      {children}
    </header>
  )
}
