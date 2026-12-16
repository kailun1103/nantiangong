import { useEffect, useState } from 'react'
import { bookingErrorMessage } from '../bookingErrors'
import type { NotifyOptions } from './types'
import type { WorkspaceToast } from './useWorkspaceToasts'

/*
 * 行事曆的提示訊息：畫面下方（手機在上方，避開下方的編輯區）一行深色提示，可附「復原」。
 * 後台共用的 ToastProvider 沒有動作按鈕，所以在這裡另外做一個小的。
 * 有復原的 6 秒、其他 4 秒後消失（滑鼠停留或焦點在提示上時暫停）。
 */

const UNDO_MS = 6000
const PLAIN_MS = 4000

function ToastLine({ toast, onDismiss, onUndo }: { toast: WorkspaceToast; onDismiss(id: number): void; onUndo(toast: WorkspaceToast): void }) {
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
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex items-center gap-3.5 rounded-[2px] bg-ink px-3.5 py-2 text-[0.9375rem] text-white shadow-[0_6px_20px_rgb(0_0_0/0.22)]"
    >
      <span>{toast.message}</span>
      {toast.undo && (
        <button
          type="button"
          onClick={() => onUndo(toast)}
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
}

/** 提示列；播報區域一直存在，讀屏軟體才會讀出新加入的訊息 */
export function WorkspaceToasts({ toasts, onDismiss, notify }: Props) {
  async function undo(toast: WorkspaceToast) {
    onDismiss(toast.id)
    try {
      await toast.undo?.()
      notify('已復原')
    } catch (error) {
      notify(`無法復原：${bookingErrorMessage(error)}`)
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top,0px))] z-50 flex justify-center lg:top-auto lg:bottom-5"
    >
      <ul aria-label="提示訊息" className="flex max-w-full flex-col items-center gap-2">
        {toasts.map((toast) => (
          <ToastLine key={toast.id} toast={toast} onDismiss={onDismiss} onUndo={(t) => void undo(t)} />
        ))}
      </ul>
    </div>
  )
}
