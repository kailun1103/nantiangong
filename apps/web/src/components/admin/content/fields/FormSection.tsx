import { useId, type ReactNode } from 'react'

interface Props {
  title: string
  description?: ReactNode
  children: ReactNode
}

/** 編輯表單的分區：標題、說明與欄位 */
export default function FormSection({ title, description, children }: Props) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="border-t border-line pt-6 first:border-t-0 first:pt-0">
      <h2 id={id} className="font-serif text-xl font-semibold tracking-[0.06em]">
        {title}
      </h2>
      {description && <div className="mt-1 text-[0.9375rem] text-ink-muted">{description}</div>}
      <div className="mt-5 flex flex-col gap-6">{children}</div>
    </section>
  )
}
