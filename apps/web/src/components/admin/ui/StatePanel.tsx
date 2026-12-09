import type { ReactNode } from 'react'

interface Props {
  title: string
  children?: ReactNode
  /** 操作按鈕或連結 */
  actions?: ReactNode
  icon?: ReactNode
  tone?: 'neutral' | 'danger'
  /** 動態出現的狀態用 status／alert 讓讀屏軟體播報 */
  role?: 'status' | 'alert'
  /** 標題層級：整頁只有這個狀態時用 h1（例如無權限、找不到頁面），讓讀屏軟體有頁面標題；預設為一般段落 */
  headingLevel?: 'h1' | 'h2' | 'p'
  className?: string
}

/** 各種狀態畫面（無資料、無權限、錯誤…）的共用外框 */
export default function StatePanel({ title, children, actions, icon, tone = 'neutral', role, headingLevel = 'p', className = '' }: Props) {
  const Heading = headingLevel
  return (
    <div
      role={role}
      className={`flex flex-col items-start gap-3 border px-5 py-8 md:px-8 md:py-10 ${
        tone === 'danger' ? 'border-vermilion/40 bg-[#fbf0ee]' : 'border-line bg-paper'
      } ${className}`}
    >
      {icon && (
        <span aria-hidden="true" className={tone === 'danger' ? 'text-vermilion' : 'text-ink-muted'}>
          {icon}
        </span>
      )}
      <Heading className="font-serif text-xl font-semibold tracking-[0.06em] text-ink">{title}</Heading>
      {children && <div className="max-w-[40em] text-ink-soft">{children}</div>}
      {actions && <div className="mt-2 flex flex-wrap gap-3">{actions}</div>}
    </div>
  )
}
