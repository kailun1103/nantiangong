import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { ToastContext, type ToastApi, type ToastOptions, type ToastTone } from './useToast'

interface ToastItem {
  id: number
  title: string
  description?: string
  tone: ToastTone
}

/** 成功與一般通知 6 秒後自動關閉（滑鼠停留或焦點在通知上時暫停）；錯誤需要手動關閉，避免來不及閱讀 */
const AUTO_DISMISS_MS = 6000

const TONE_STYLES: Record<ToastTone, { icon: ReactNode; className: string }> = {
  success: { icon: <CheckCircle2 size={20} aria-hidden="true" className="text-[#3d6b47]" />, className: 'border-l-[#3d6b47]' },
  error: { icon: <XCircle size={20} aria-hidden="true" className="text-vermilion" />, className: 'border-l-vermilion' },
  info: { icon: <Info size={20} aria-hidden="true" className="text-ink-soft" />, className: 'border-l-ink-soft' },
}

function ToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false)
  const { icon, className } = TONE_STYLES[toast.tone]

  useEffect(() => {
    if (toast.tone === 'error' || paused) return
    const timer = window.setTimeout(() => onDismiss(toast.id), AUTO_DISMISS_MS)
    return () => window.clearTimeout(timer)
  }, [toast.id, toast.tone, paused, onDismiss])

  return (
    <li
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={`pointer-events-auto flex items-start gap-3 border border-l-4 border-line bg-white px-4 py-3 shadow-[0_12px_32px_-16px_rgb(43_43_43/0.5)] ${className}`}
    >
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-ink">{toast.title}</p>
        {toast.description && <p className="mt-0.5 text-[0.9375rem] text-ink-soft">{toast.description}</p>}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        className="-mr-1 inline-flex size-9 shrink-0 items-center justify-center text-ink-muted hover:text-ink"
      >
        <X size={18} aria-hidden="true" />
        <span className="sr-only">關閉通知</span>
      </button>
    </li>
  )
}

/**
 * 操作結果通知。播報區域在頁面載入時就存在，讀屏軟體才會讀出後來加入的訊息：
 * 成功與一般通知用 polite（status），錯誤用 assertive（alert）。
 */
export default function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const show = useCallback((options: ToastOptions) => {
    const id = nextId.current++
    // 最多同時保留 4 則，避免遮住畫面
    setToasts((current) => [...current, { id, title: options.title, description: options.description, tone: options.tone ?? 'info' }].slice(-4))
  }, [])

  const api = useMemo<ToastApi>(
    () => ({
      show,
      dismiss,
      success: (title, description) => show({ title, description, tone: 'success' }),
      error: (title, description) => show({ title, description, tone: 'error' }),
    }),
    [show, dismiss],
  )

  const polite = toasts.filter((toast) => toast.tone !== 'error')
  const assertive = toasts.filter((toast) => toast.tone === 'error')

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-50 flex flex-col gap-2 sm:inset-x-auto sm:right-5 sm:w-96">
        <div role="alert">
          <ul aria-label="錯誤通知" className="flex flex-col gap-2">
            {assertive.map((toast) => (
              <ToastCard key={toast.id} toast={toast} onDismiss={dismiss} />
            ))}
          </ul>
        </div>
        <div role="status">
          <ul aria-label="操作通知" className="flex flex-col gap-2">
            {polite.map((toast) => (
              <ToastCard key={toast.id} toast={toast} onDismiss={dismiss} />
            ))}
          </ul>
        </div>
      </div>
    </ToastContext.Provider>
  )
}
