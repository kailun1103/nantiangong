import { useEffect, useRef, useState } from 'react'
import { bookingErrorMessage } from '../bookingErrors'
import type { NotifyOptions } from './types'
import type { WorkspaceToast } from './useWorkspaceToasts'

/*
 * 行事曆的提示訊息：畫面下方（手機在上方，避開下方的編輯區）一行深色提示，可附「復原」。
 * 後台共用的 ToastProvider 沒有動作按鈕，所以在這裡另外做一個小的。
 * 有復原的 6 秒、其他 4 秒後消失（滑鼠停留或焦點在提示上時暫停）。
 * 鍵盤：Ctrl+Z（Mac 為 ⌘Z）復原最新一則（焦點在文字欄位時不攔，留給欄位自己的復原）。
 * 按了復原後提示消失，焦點回到進入提示前的位置；那個元素已不在畫面上時交給 onFocusLost。
 */

/** 焦點在這些元素時 Ctrl+Z 交給瀏覽器（欄位內的文字復原） */
const TEXT_ENTRY =
  'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=""], [contenteditable="true"]'

function isUndoKey(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z'
}

const UNDO_MS = 6000
const PLAIN_MS = 4000

interface ToastLineProps {
  toast: WorkspaceToast
  onDismiss(id: number): void
  onUndo(toast: WorkspaceToast): void
  /** 焦點從提示外移進來時記下來源，復原後回到那裡 */
  onFocusEnter(from: Element | null): void
}

function ToastLine({ toast, onDismiss, onUndo, onFocusEnter }: ToastLineProps) {
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (paused) return
    const timer = window.setTimeout(() => onDismiss(toast.id), toast.undo ? UNDO_MS : PLAIN_MS)
    return () => window.clearTimeout(timer)
  }, [paused, toast.id, toast.undo, onDismiss])

  return (
    <li
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={(event) => {
        setPaused(true)
        if (!event.currentTarget.contains(event.relatedTarget)) onFocusEnter(event.relatedTarget)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false)
      }}
      className="pointer-events-auto flex items-center gap-3.5 rounded-[2px] bg-ink px-3.5 py-2 text-[0.9375rem] text-white shadow-[0_6px_20px_rgb(0_0_0/0.22)]"
    >
      <span>{toast.message}</span>
      {toast.undo && (
        <button
          type="button"
          onClick={() => onUndo(toast)}
          aria-keyshortcuts="Control+Z Meta+Z"
          title="Ctrl+Z"
          className="shrink-0 rounded-[2px] border border-[#999] px-3 py-px hover:bg-white hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          復原
        </button>
      )}
    </li>
  )
}

interface Props {
  toasts: WorkspaceToast[]
  onDismiss(id: number): void
  /** 復原完成或失敗後的提示 */
  notify(message: string, options?: NotifyOptions): void
  /** 復原後原本的焦點位置已不存在：由工作區決定焦點去處 */
  onFocusLost?(): void
}

/** 提示列；播報區域一直存在，讀屏軟體才會讀出新加入的訊息 */
export function WorkspaceToasts({ toasts, onDismiss, notify, onFocusLost }: Props) {
  const listRef = useRef<HTMLUListElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)

  function rememberFocus(from: Element | null) {
    if (from instanceof HTMLElement && from !== document.body) returnFocusRef.current = from
  }

  async function undo(toast: WorkspaceToast) {
    // 提示消失後焦點會掉到頁面最前面：只有焦點原本在提示裡（或已掉到頁面）時才移回去
    const active = document.activeElement
    const hadFocus = !active || active === document.body || Boolean(listRef.current?.contains(active))
    onDismiss(toast.id)
    if (hadFocus) {
      const target = returnFocusRef.current
      if (target && target.isConnected && !target.matches(':disabled')) target.focus({ preventScroll: true })
      else onFocusLost?.()
    }
    returnFocusRef.current = null
    try {
      await toast.undo?.()
      notify('已復原')
    } catch (error) {
      notify(`無法復原：${bookingErrorMessage(error)}`)
    }
    // 復原改變了畫面（例如原本的按鈕跟著消失）：焦點掉到頁面時交給工作區
    if (!document.activeElement || document.activeElement === document.body) onFocusLost?.()
  }

  // Ctrl+Z：復原最新一則可復原的提示
  const latestUndo = [...toasts].reverse().find((t) => t.undo)
  const undoRef = useRef(undo)
  useEffect(() => {
    undoRef.current = undo
  })
  useEffect(() => {
    if (!latestUndo) return
    const toast = latestUndo
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || !isUndoKey(event)) return
      if (event.target instanceof Element && event.target.closest(TEXT_ENTRY)) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      void undoRef.current(toast)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [latestUndo])

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top,0px))] z-50 flex justify-center lg:top-auto lg:bottom-5"
    >
      <ul ref={listRef} aria-label="提示訊息" className="flex max-w-full flex-col items-center gap-2">
        {toasts.map((toast) => (
          <ToastLine key={toast.id} toast={toast} onDismiss={onDismiss} onUndo={(t) => void undo(t)} onFocusEnter={rememberFocus} />
        ))}
      </ul>
    </div>
  )
}
