import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { AlertTriangle } from 'lucide-react'
import { textLength } from '../../../lib/textLength'

export interface ConfirmReasonField {
  label: string
  required?: boolean
  maxLength?: number
  /** 欄位說明，例如「原因會寫入操作紀錄」 */
  description?: string
}

interface Props {
  open: boolean
  title: string
  /** 說明操作的影響（例如「取消後會通知預約人，名額釋出」） */
  description: ReactNode
  confirmLabel: string
  cancelLabel?: string
  /** danger：不可復原或影響他人的操作，確認按鈕以警示樣式呈現 */
  tone?: 'default' | 'danger'
  /** 需要填寫原因時提供；確認時把原因傳給 onConfirm */
  reason?: ConfirmReasonField
  /** 送出中：按鈕停用、Esc 不關閉 */
  pending?: boolean
  /** 失敗訊息（可含清單，例如仍引用的來源）：對話框保持開啟，保留已填的原因讓使用者重試 */
  error?: ReactNode
  onConfirm: (reason: string) => void
  onCancel: () => void
  /**
   * 操作成功後觸發按鈕可能消失（例如確認後「確認預約」按鈕不再出現）；這時焦點移到這裡。
   * 需可聚焦（tabIndex={-1}）。未提供時移到後台主要內容區，不讓焦點掉到頁面最前面。
   */
  fallbackFocusRef?: RefObject<HTMLElement | null>
}

/** 後台外框的主要內容區（AdminLayout 的 main，tabIndex=-1） */
const ADMIN_MAIN_ID = 'admin-main'

/** 內容裡標記「開啟時要聚焦」的元素；由外層在 showModal 之後聚焦一次 */
const INITIAL_FOCUS_ATTR = 'data-initial-focus'

/**
 * 確認對話框（原生 <dialog> showModal）：
 * - 開啟時背景不可操作，焦點限制在對話框內；
 * - Esc 或「取消」關閉，關閉後焦點回到開啟前的觸發按鈕；
 * - 可要求填寫原因（必填時未填會提示並聚焦）。
 * 內容刻意不用 <form>：對話框常放在呼叫端的表單裡（例如預約設定、未儲存提醒），
 * 巢狀表單不合 HTML 規範，Chromium 也不會把內層的 submit 事件往外層傳，
 * React 的 onSubmit 因此收不到，瀏覽器改以 GET 送出外層表單而重新整理頁面。
 */
export default function ConfirmDialog({ open, fallbackFocusRef, ...props }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  // 曾經開啟過才在關閉時處理焦點（初次掛載時 open 為 false，不能搶走焦點）
  const wasOpenRef = useRef(false)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      // 焦點在 body（例如從已收起的手機選單觸發、或按瀏覽器上一頁被攔下）時沒有觸發元素可還
      const active = document.activeElement
      returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null
      wasOpenRef.current = true
      dialog.showModal()
      // 初始焦點只在開啟時設定一次。內容與對話框在同一次 commit 掛載，但對話框開啟前聚焦會被瀏覽器忽略，
      // 所以在 showModal 之後才聚焦；之後呼叫端重新渲染（例如非同步載入完成）也不會把焦點拉回來
      dialog.querySelector<HTMLElement>(`[${INITIAL_FOCUS_ATTR}]`)?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  // 關閉時把焦點還給觸發按鈕；按鈕已因狀態改變而移除、停用（例如送審後變成停用的「已送審」）
  // 或不再顯示（例如已收起的手機選單裡的連結）時無法聚焦，改到 fallbackFocusRef 或主要內容區
  useEffect(() => {
    if (open || !wasOpenRef.current) return
    wasOpenRef.current = false
    const target = returnFocusRef.current
    returnFocusRef.current = null
    const focusable = target !== null && target.isConnected && !target.matches(':disabled') && target.getClientRects().length > 0
    if (focusable) target.focus()
    else (fallbackFocusRef?.current ?? document.getElementById(ADMIN_MAIN_ID))?.focus({ preventScroll: true })
  }, [open, fallbackFocusRef])

  return (
    <dialog
      ref={dialogRef}
      // 關閉時內容不渲染，不留下指向不存在元素的 aria 參照
      aria-labelledby={open ? titleId : undefined}
      aria-describedby={open ? descriptionId : undefined}
      onCancel={(e) => {
        // Esc：由父元件決定是否關閉，避免 dialog 狀態與 open 不一致
        e.preventDefault()
        if (!props.pending) props.onCancel()
      }}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] max-w-none border border-line-strong bg-paper p-0 text-ink shadow-[0_24px_60px_-20px_rgb(43_43_43/0.45)] backdrop:bg-ink/40"
    >
      {open && <ConfirmDialogBody {...props} titleId={titleId} descriptionId={descriptionId} />}
    </dialog>
  )
}

/** 對話框內容：每次開啟重新掛載，原因欄位從空白開始 */
function ConfirmDialogBody({
  title,
  description,
  confirmLabel,
  cancelLabel = '取消',
  tone = 'default',
  reason,
  pending = false,
  error,
  onConfirm,
  onCancel,
  titleId,
  descriptionId,
}: Omit<Props, 'open' | 'fallbackFocusRef'> & { titleId: string; descriptionId: string }) {
  const [reasonText, setReasonText] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const reasonRef = useRef<HTMLTextAreaElement>(null)
  const reasonId = useId()
  // 開啟時的初始焦點（由外層在 showModal 後聚焦）：有原因欄位時放在欄位，其餘放在取消，避免一開啟就按 Enter 誤觸
  const initialFocus: 'reason' | 'cancel' = reason ? 'reason' : 'cancel'
  const initialFocusProps = (target: typeof initialFocus) => (target === initialFocus ? { [INITIAL_FOCUS_ATTR]: '' } : {})

  function confirm() {
    if (pending) return
    const trimmed = reasonText.trim()
    if (reason?.required && !trimmed) {
      setReasonError(`請填寫${reason.label}`)
      reasonRef.current?.focus()
      return
    }
    if (reason?.maxLength && textLength(trimmed) > reason.maxLength) {
      setReasonError(`${reason.label}請在 ${reason.maxLength} 字以內`)
      reasonRef.current?.focus()
      return
    }
    setReasonError(null)
    onConfirm(trimmed)
  }

  const reasonDescribedBy = [reasonError ? `${reasonId}-error` : '', reason?.description ? `${reasonId}-description` : '']
    .filter(Boolean)
    .join(' ')

  return (
    <div className="flex flex-col gap-5 p-6 md:p-7">
      <div className="flex items-start gap-3">
        {tone === 'danger' && <AlertTriangle size={24} aria-hidden="true" className="mt-1 shrink-0 text-vermilion" />}
        <h2 id={titleId} className="text-xl tracking-[0.06em]">
          {title}
        </h2>
      </div>
      <div id={descriptionId} className="text-ink-soft">
        {description}
      </div>

      {reason && (
        <div>
          <label htmlFor={reasonId} className="flex items-baseline gap-2 font-medium">
            {reason.label}
            <span className={`text-sm font-normal ${reason.required ? 'text-vermilion' : 'text-ink-muted'}`}>
              {reason.required ? '必填' : '選填'}
            </span>
          </label>
          {reason.description && (
            <p id={`${reasonId}-description`} className="mt-1 text-[0.9375rem] text-ink-muted">
              {reason.description}
            </p>
          )}
          <textarea
            ref={reasonRef}
            {...initialFocusProps('reason')}
            id={reasonId}
            rows={3}
            value={reasonText}
            onChange={(e) => {
              setReasonText(e.target.value)
              if (reasonError) setReasonError(null)
            }}
            aria-invalid={reasonError ? true : undefined}
            aria-required={reason.required ? true : undefined}
            aria-describedby={reasonDescribedBy || undefined}
            className="field mt-2 resize-y"
          />
          <div className="mt-1 flex justify-between gap-4">
            {reasonError ? (
              <p id={`${reasonId}-error`} className="text-[0.9375rem] text-vermilion">
                {reasonError}
              </p>
            ) : (
              <span />
            )}
            {reason.maxLength && (
              <p className="text-[0.9375rem] text-ink-muted tabular-nums">
                {textLength(reasonText.trim())}／{reason.maxLength}
              </p>
            )}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          {error}
        </div>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" {...initialFocusProps('cancel')} onClick={onCancel} disabled={pending} className="btn btn-outline btn-sm">
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={pending}
          aria-busy={pending}
          className={`btn btn-sm ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
        >
          {pending ? '處理中…' : confirmLabel}
        </button>
      </div>
    </div>
  )
}
