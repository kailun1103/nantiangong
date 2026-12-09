import type { ReactNode } from 'react'

interface Props {
  id?: string
  title: ReactNode
  description?: ReactNode
  className?: string
}

export default function SectionTitle({ id, title, description, className = '' }: Props) {
  return (
    <div className={className}>
      <h2 id={id} className="text-[clamp(1.75rem,3.4vw,2.5rem)] tracking-[0.12em]">
        {title}
      </h2>
      {description && <p className="mt-4 max-w-[34em] text-ink-soft">{description}</p>}
    </div>
  )
}
