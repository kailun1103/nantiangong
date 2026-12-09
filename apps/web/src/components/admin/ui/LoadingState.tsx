import { LoaderCircle } from 'lucide-react'

interface Props {
  label?: string
  className?: string
}

/** 初次載入：保留版面高度並告知讀屏軟體正在載入 */
export default function LoadingState({ label = '載入中…', className = '' }: Props) {
  return (
    <div role="status" aria-live="polite" className={`flex min-h-40 items-center justify-center gap-3 text-ink-muted ${className}`}>
      <LoaderCircle size={22} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      <span>{label}</span>
    </div>
  )
}
