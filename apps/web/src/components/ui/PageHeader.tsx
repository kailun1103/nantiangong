import type { ReactNode } from 'react'
import { delay } from '../../lib/motion'

interface Props {
  title: string
  description?: ReactNode
  children?: ReactNode
  /** 標題下方緊接段落導覽（SubNav）時縮小下方留白，讓導覽貼著標題 */
  tight?: boolean
  /** 標題右側的內容（例如照片）：寬螢幕與標題、說明左右並排並垂直置中，窄螢幕排在說明下方 */
  aside?: ReactNode
  /** 標題層級；草稿預覽和其他頁面內容排在一起時用 2 */
  level?: 1 | 2
}

/** 內頁標題：大標＋一句說明，不加多餘標籤 */
export default function PageHeader({ title, description, children, tight = false, aside, level = 1 }: Props) {
  const Heading = level === 1 ? 'h1' : 'h2'
  const text = (
    <>
      <Heading className="hero-rise text-[clamp(2.25rem,6vw,3.75rem)] leading-tight tracking-[0.12em]">{title}</Heading>
      {description && (
        <p className="hero-rise mt-6 max-w-[38em] text-lg leading-relaxed text-ink-soft" style={delay(100)}>
          {description}
        </p>
      )}
      {children}
    </>
  )

  return (
    <header
      className={`wrap pt-10 md:pt-15 ${tight ? 'pb-6 md:pb-9' : 'pb-12 md:pb-16'} ${
        aside ? 'grid gap-8 lg:grid-cols-12 lg:items-center lg:gap-x-16' : ''
      }`}
    >
      {aside ? <div className="lg:col-span-6">{text}</div> : text}
      {aside && (
        <div className="hero-rise lg:col-span-6 lg:col-start-7" style={delay(150)}>
          {aside}
        </div>
      )}
    </header>
  )
}
