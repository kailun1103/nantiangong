import { AlertCircle, Check, CircleDot, LoaderCircle } from 'lucide-react'
import { formatAdminTime } from './format'

/** unsaved：有變更尚未儲存；saving：儲存中；saved：已儲存；failed：儲存失敗 */
export type SaveState = 'unsaved' | 'saving' | 'saved' | 'failed'

const LABELS: Record<SaveState, string> = {
  unsaved: '尚未儲存',
  saving: '儲存中',
  saved: '已儲存',
  failed: '儲存失敗',
}

interface Props {
  state: SaveState
  /** 最後成功儲存的時間（顯示台北時間時分） */
  savedAt?: Date | string
  /** 失敗原因 */
  errorMessage?: string
  /** 提供時在失敗狀態顯示「重試」 */
  onRetry?: () => void
  className?: string
}

/** 編輯頁的儲存狀態；以文字與圖示表示，不只靠顏色，並以 polite 播報變化 */
export default function SaveStatus({ state, savedAt, errorMessage, onRetry, className = '' }: Props) {
  return (
    <div role="status" aria-live="polite" className={`inline-flex flex-wrap items-center gap-2 text-[0.9375rem] ${className}`}>
      {state === 'saving' && <LoaderCircle size={16} aria-hidden="true" className="animate-spin text-ink-muted motion-reduce:animate-none" />}
      {state === 'saved' && <Check size={16} aria-hidden="true" className="text-[#3d6b47]" />}
      {state === 'unsaved' && <CircleDot size={16} aria-hidden="true" className="text-[#8a5a12]" />}
      {state === 'failed' && <AlertCircle size={16} aria-hidden="true" className="text-vermilion" />}
      <span className={state === 'failed' ? 'text-vermilion' : 'text-ink-soft'}>
        {LABELS[state]}
        {state === 'saved' && savedAt && <span className="text-ink-muted">（{formatAdminTime(savedAt)}）</span>}
      </span>
      {state === 'failed' && errorMessage && <span className="text-ink-soft">{errorMessage}</span>}
      {state === 'failed' && onRetry && (
        <button type="button" onClick={onRetry} className="text-link min-h-9 text-[0.9375rem]">
          重試
        </button>
      )}
    </div>
  )
}
