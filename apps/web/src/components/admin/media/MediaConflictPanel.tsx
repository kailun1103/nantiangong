import { Copy, GitMerge, RotateCcw } from 'lucide-react'
import type { MediaDetail } from '../../../hooks/admin/media/api'
import StatusBadge from '../ui/StatusBadge'
import { formatAdminDateTime } from '../ui/format'
import { mediaConflictRows, type MediaFieldValues } from './mediaFormat'

export type ConflictState = { status: 'loading' } | { status: 'ready'; latest: MediaDetail } | { status: 'error'; message: string }

interface Props {
  state: ConflictState
  /** 開始編輯時的版本內容（比對基準） */
  base: MediaFieldValues
  /** 自己的未存內容 */
  mine: MediaFieldValues
  latestValues: MediaFieldValues | null
  pending: boolean
  onApplyMine: () => void
  onCopyMine: () => void
  onDiscard: () => void
}

/**
 * 編輯衝突：列出其他人儲存的最新版本與自己的未存內容，由使用者選擇
 * 「把我改過的欄位套用到最新版本並儲存」、「複製我的內容」或「放棄我的修改並載入最新版本」。
 * 不會自動覆蓋任何一方。
 */
export default function MediaConflictPanel({ state, base, mine, latestValues, pending, onApplyMine, onCopyMine, onDiscard }: Props) {
  const rows = state.status === 'ready' && latestValues ? mediaConflictRows(base, latestValues, mine) : []
  const mineChanged = rows.some((row) => row.changedByMe)

  return (
    <div role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
      <p className="font-medium text-ink">這張照片的資訊剛被其他人更新</p>
      {state.status === 'loading' && <p className="mt-1">正在取得最新版本…</p>}
      {state.status === 'error' && <p className="mt-1">無法取得最新版本（{state.message}）。你的輸入仍保留在下方，可以先複製，再重新載入。</p>}
      {state.status === 'ready' && (
        <>
          <p className="mt-1">
            你的輸入仍保留在下方表單。最新版本於 {formatAdminDateTime(state.latest.updatedAt)} 儲存，以下是和你的內容不同的欄位：
          </p>
          {rows.length > 0 ? (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[28rem] border-collapse bg-paper text-[0.9375rem]">
                <caption className="sr-only">最新版本與你的未存內容比對</caption>
                <thead>
                  <tr className="border-b border-line text-left text-sm text-ink-muted">
                    <th scope="col" className="px-3 py-2 font-medium">
                      欄位
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      最新版本（其他人儲存）
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      你的未存內容
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.key} className="border-b border-line align-top last:border-b-0">
                      <th scope="row" className="px-3 py-2 text-left font-medium whitespace-nowrap">
                        {row.label}
                      </th>
                      <td className="px-3 py-2 break-all">{row.latest}</td>
                      <td className="px-3 py-2 break-all">
                        {row.mine}
                        {row.changedByMe && (
                          <span className="ml-2 inline-block">
                            <StatusBadge tone="warning">你改過</StatusBadge>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-1">內容與最新版本相同，重新載入即可繼續編輯。</p>
          )}
          {mineChanged && <p className="mt-2 text-sm">套用時只會送出標示「你改過」的欄位；你沒改的欄位保留其他人的修改。</p>}
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {state.status === 'ready' && mineChanged && (
          <button type="button" onClick={onApplyMine} disabled={pending} aria-busy={pending} className="btn btn-sm btn-primary">
            <GitMerge size={16} aria-hidden="true" />
            {pending ? '儲存中…' : '套用我的修改到最新版本並儲存'}
          </button>
        )}
        <button type="button" onClick={onCopyMine} className="btn btn-sm btn-outline">
          <Copy size={16} aria-hidden="true" />
          複製我的內容
        </button>
        <button type="button" onClick={onDiscard} disabled={pending} className="btn btn-sm btn-outline">
          <RotateCcw size={16} aria-hidden="true" />
          放棄我的修改，載入最新版本
        </button>
      </div>
    </div>
  )
}
