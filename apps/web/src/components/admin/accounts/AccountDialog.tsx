import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'

interface Props {
  open: boolean
  title: string
  description?: ReactNode
  children: ReactNode
  submitLabel: string
  /** 送出中：按鈕停用、Esc 與關閉鈕不關閉 */
  pending?: boolean
  /** 整體錯誤（例如最後一位管理員、權限不足）；欄位錯誤請放在欄位旁 */
  error?: string | null
  onSubmit: () => void
  onClose: () => void
}

/**
 * 帳號管理用的表單對話框（原生 <dialog> showModal）：
 * 背景不可操作、焦點限制在對話框內、Esc 關閉，關閉後焦點回到觸發按鈕；
 * 開啟時聚焦第一個欄位，送出失敗時錯誤以 role=alert 播報，已填內容保留。
 */
export default function AccountDialog({
  open,
  title,
  description,
  children,
  submitLabel,
  pending = false,
  error,
  onSubmit,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      dialog.showModal()
      formRef.current?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])')?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    if (open) return
    const target = returnFocusRef.current
    returnFocusRef.current = null
    if (target?.isConnected) target.focus()
  }, [open])

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!pending) onSubmit()
  }

  return (
    <dialog
      ref={dialogRef}
      // 關閉時內容不渲染，不留下指向不存在元素的 aria 參照
      aria-labelledby={open ? titleId : undefined}
      aria-describedby={open && description ? descriptionId : undefined}
      onCancel={(e) => {
        e.preventDefault()
        if (!pending) onClose()
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] max-w-none border border-line-strong bg-paper p-0 text-ink shadow-[0_24px_60px_-20px_rgb(43_43_43/0.45)] backdrop:bg-ink/40"
    >
      {open && (
        <form ref={formRef} onSubmit={submit} noValidate className="flex max-h-[calc(100dvh-2rem)] flex-col">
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
              disabled={pending}
              className="inline-flex size-10 shrink-0 items-center justify-center text-ink-soft hover:text-vermilion disabled:opacity-40"
            >
              <X size={20} aria-hidden="true" />
              <span className="sr-only">關閉</span>
            </button>
          </div>
          <div className="flex flex-col gap-5 overflow-y-auto px-5 py-5 md:px-7">
            {children}
            {error && (
              <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
                {error}
              </p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-3 border-t border-line px-5 py-4 sm:flex-row sm:justify-end md:px-7">
            <button type="button" onClick={onClose} disabled={pending} className="btn btn-outline btn-sm">
              取消
            </button>
            <button type="submit" disabled={pending} aria-busy={pending} className="btn btn-primary btn-sm">
              {pending ? '處理中…' : submitLabel}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}
