import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import { X } from 'lucide-react'

interface Props {
  open: boolean
  title: string
  /** 標題下的說明 */
  description?: ReactNode
  children: ReactNode
  /** 底部按鈕列 */
  footer?: ReactNode
  /** 關閉（Esc、右上角關閉鈕）；busy 時不關閉 */
  onClose: () => void
  busy?: boolean
  size?: 'md' | 'lg' | 'xl'
  /** 開啟後的初始焦點元素選擇器（預設為對話框內第一個可聚焦元素） */
  initialFocus?: string
  /**
   * 關閉後原本的觸發元素已移除或停用時，焦點改移到這裡（需可聚焦，例如 tabIndex={-1} 的標題）；
   * 未提供時移到後台主要內容區，不讓焦點掉到頁面最前面。
   */
  fallbackFocusRef?: RefObject<HTMLElement | null>
}

/** 後台外框的主要內容區（AdminLayout 的 main，tabIndex=-1） */
const ADMIN_MAIN_ID = 'admin-main'

const SIZES = {
  md: 'w-[min(32rem,calc(100vw-2rem))]',
  lg: 'w-[min(48rem,calc(100vw-2rem))]',
  xl: 'w-[min(72rem,calc(100vw-2rem))]',
} as const

const FOCUSABLE = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'

/**
 * 一般用途的對話框（原生 <dialog> showModal）：
 * 背景不可操作、焦點限制在對話框內、Esc 關閉，關閉後焦點回到開啟前的元素。
 * 共用的 ConfirmDialog 只處理確認＋原因；表單、比對等較大的內容用這個。
 */
export default function ModalDialog({ open, title, description, children, footer, onClose, busy = false, size = 'md', initialFocus, fallbackFocusRef }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      wasOpenRef.current = true
      const active = document.activeElement
      // 焦點已在 body（例如觸發按鈕載入時被停用）時不記錄，關閉後改用 fallback
      returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null
      dialog.showModal()
      const target =
        (initialFocus ? dialog.querySelector<HTMLElement>(initialFocus) : null) ??
        dialog.querySelector<HTMLElement>(`[data-dialog-body] ${FOCUSABLE}`) ??
        dialog.querySelector<HTMLElement>(FOCUSABLE)
      target?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open, initialFocus])

  useEffect(() => {
    if (open || !wasOpenRef.current) return
    wasOpenRef.current = false
    const target = returnFocusRef.current
    returnFocusRef.current = null
    if (target?.isConnected) target.focus()
    if (!target || document.activeElement !== target) (fallbackFocusRef?.current ?? document.getElementById(ADMIN_MAIN_ID))?.focus({ preventScroll: true })
  }, [open, fallbackFocusRef])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      className={`m-auto max-h-[calc(100dvh-2rem)] max-w-none border border-line-strong bg-paper p-0 text-ink shadow-[0_24px_60px_-20px_rgb(43_43_43/0.45)] backdrop:bg-ink/40 ${SIZES[size]}`}
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 md:px-7">
            <div className="min-w-0">
              <h2 id={titleId} className="text-xl tracking-[0.06em]">
                {title}
              </h2>
              {description && (
                <div id={descriptionId} className="mt-1 text-[0.9375rem] text-ink-soft">
                  {description}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="-mr-2 inline-flex size-10 shrink-0 items-center justify-center text-ink-muted hover:text-ink disabled:opacity-40"
            >
              <X size={20} aria-hidden="true" />
              <span className="sr-only">關閉</span>
            </button>
          </div>
          <div data-dialog-body className="min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-7">
            {children}
          </div>
          {footer && <div className="flex flex-col-reverse gap-3 border-t border-line px-5 py-4 sm:flex-row sm:justify-end md:px-7">{footer}</div>}
        </div>
      )}
    </dialog>
  )
}
