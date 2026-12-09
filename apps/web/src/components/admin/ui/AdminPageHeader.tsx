import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'

interface Props {
  title: string
  description?: ReactNode
  /** 詳細頁的返回位置（例如列表，帶著原本的篩選查詢字串） */
  back?: { to: string; label: string }
  /** 標題旁的狀態，例如 <StatusBadge> */
  status?: ReactNode
  /** 識別資訊與最後更新者／時間等 */
  meta?: ReactNode
  /** 主要操作按鈕 */
  actions?: ReactNode
}

/** 後台頁首：返回、標題、狀態、說明與主要操作 */
export default function AdminPageHeader({ title, description, back, status, meta, actions }: Props) {
  return (
    <header className="mb-6 flex flex-col gap-4 border-b border-line pb-5 md:mb-8">
      {back && (
        <Link to={back.to} className="inline-flex min-h-10 w-fit items-center gap-1.5 text-ink-soft hover:text-vermilion">
          <ArrowLeft size={18} aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[clamp(1.5rem,3vw,1.875rem)] leading-tight tracking-[0.06em] break-words">{title}</h1>
            {status}
          </div>
          {description && <div className="mt-2 max-w-[48em] text-ink-soft">{description}</div>}
          {meta && <div className="mt-2 text-[0.9375rem] text-ink-muted">{meta}</div>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  )
}
