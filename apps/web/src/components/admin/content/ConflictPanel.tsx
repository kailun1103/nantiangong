import { useId, useState } from 'react'
import { AlertTriangle, ClipboardCopy, RefreshCw } from 'lucide-react'
import ConfirmDialog from '../ui/ConfirmDialog'
import LoadingState from '../ui/LoadingState'
import { formatAdminDateTime } from '../ui/format'
import { getErrorMessage } from '../../../lib/api/errors'
import PayloadDiff from './ui/PayloadDiff'
import { payloadToClipboardText, type FieldLabels } from './model/diff'

export interface ServerDraftSnapshot {
  payload: unknown
  version: number
  updatedAt?: string | null
  updatedByName?: string | null
}

interface Props {
  /** 伺服器目前的草稿；載入中為 null */
  server: ServerDraftSnapshot | null
  serverError?: unknown
  onRetryLoadServer: () => void
  /** 本機尚未儲存的內容 */
  local: unknown
  labels: FieldLabels
  /** 捨棄本機內容，改用伺服器版本 */
  onReload: () => void
  /** 以本機內容為準，基於伺服器最新 version 重新儲存 */
  onOverwrite: () => void
  busy?: boolean
}

/**
 * 多人同時編輯的衝突畫面：自動儲存已停止。
 * 顯示伺服器最新版本與自己的未存內容的差異、可複製自己的內容，由使用者選擇重新載入或以自己的內容覆寫。
 */
export default function ConflictPanel({ server, serverError, onRetryLoadServer, local, labels, onReload, onOverwrite, busy = false }: Props) {
  const [confirm, setConfirm] = useState<'reload' | 'overwrite' | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [showText, setShowText] = useState(false)
  const textId = useId()
  const localText = payloadToClipboardText(local, labels)

  async function copyLocal() {
    try {
      await navigator.clipboard.writeText(localText)
      setCopyState('copied')
    } catch {
      // 瀏覽器不允許寫入剪貼簿（權限或非安全連線）：改為顯示全文讓使用者自行複製
      setCopyState('failed')
      setShowText(true)
    }
  }

  return (
    <section role="alert" aria-labelledby={`${textId}-title`} className="mb-6 border border-vermilion/50 bg-[#fbf0ee] px-4 py-5 md:px-6">
      <div className="flex items-start gap-3">
        <AlertTriangle size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-vermilion" />
        <div className="min-w-0 flex-1">
          <h2 id={`${textId}-title`} className="text-lg font-semibold tracking-[0.04em]">
            版本衝突：其他人已更新這份草稿，自動儲存已停止
          </h2>
          <p className="mt-1 text-ink-soft">
            你的修改還保留在這個頁面，尚未寫入。請比對差異後選擇：重新載入對方的版本（可先複製自己的內容），或以你的內容覆寫。
          </p>
          {server && (
            <p className="mt-1 text-[0.9375rem] text-ink-muted">
              伺服器最新草稿：v{server.version}
              {server.updatedByName && `，${server.updatedByName}`}
              {server.updatedAt && `於 ${formatAdminDateTime(server.updatedAt)} 儲存`}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyLocal()} className="btn btn-outline btn-sm">
              <ClipboardCopy size={16} aria-hidden="true" />
              複製我的內容
            </button>
            <button type="button" onClick={() => setShowText((v) => !v)} aria-expanded={showText} aria-controls={textId} className="btn btn-outline btn-sm">
              {showText ? '隱藏我的內容全文' : '顯示我的內容全文'}
            </button>
            <button type="button" onClick={() => setConfirm('reload')} disabled={!server || busy} className="btn btn-primary btn-sm">
              <RefreshCw size={16} aria-hidden="true" />
              重新載入伺服器版本
            </button>
            <button type="button" onClick={() => setConfirm('overwrite')} disabled={!server || busy} className="btn btn-outline btn-sm">
              以我的內容覆寫
            </button>
          </div>
          <p aria-live="polite" className="mt-2 text-[0.9375rem] text-ink-soft">
            {copyState === 'copied' && '已複製到剪貼簿。'}
            {copyState === 'failed' && '無法自動複製，請從下方全文自行選取複製。'}
          </p>

          {showText && (
            <textarea
              id={textId}
              readOnly
              value={localText}
              rows={10}
              aria-label="我的未儲存內容全文"
              onFocus={(e) => e.currentTarget.select()}
              className="field mt-3 font-sans text-[0.9375rem]"
            />
          )}

          <div className="mt-5 border-t border-vermilion/20 pt-4">
            <h3 className="font-medium">差異比對</h3>
            <div className="mt-3 bg-paper p-3 md:p-4">
              {server ? (
                <PayloadDiff
                  before={server.payload}
                  after={local}
                  labels={labels}
                  beforeLabel="伺服器最新版本"
                  afterLabel="我的未存內容"
                  emptyText="內容相同：伺服器版本與你的內容一致，可直接重新載入。"
                />
              ) : serverError ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-vermilion">無法取得伺服器最新版本：{getErrorMessage(serverError)}</p>
                  <button type="button" onClick={onRetryLoadServer} className="btn btn-outline btn-sm">
                    重試
                  </button>
                </div>
              ) : (
                <LoadingState label="正在取得伺服器最新版本…" className="min-h-20" />
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirm === 'reload'}
        title="重新載入伺服器版本？"
        description="畫面會換成伺服器上的最新草稿，你在這個頁面尚未儲存的修改會被捨棄。需要保留的話，請先按「複製我的內容」。"
        confirmLabel="重新載入"
        tone="danger"
        onConfirm={() => {
          setConfirm(null)
          onReload()
        }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'overwrite'}
        title="以你的內容覆寫？"
        description="伺服器上其他人剛儲存的修改會被你目前的內容取代，只有曾明確儲存或發布的版本能在版本紀錄找回。請確認已比對差異。"
        confirmLabel="覆寫並儲存"
        tone="danger"
        onConfirm={() => {
          setConfirm(null)
          onOverwrite()
        }}
        onCancel={() => setConfirm(null)}
      />
    </section>
  )
}
