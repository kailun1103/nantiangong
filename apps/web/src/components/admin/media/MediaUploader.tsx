import { useId, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { RotateCcw, Upload, X } from 'lucide-react'
import { ACCEPT_ATTRIBUTE, UPLOAD_STATE_LABELS, canRetryUpload, type UploadItem, type UploadItemState } from '../../../hooks/admin/media/uploadQueue'
import { useUploadQueue } from '../../../hooks/admin/media/useUploadQueue'
import StatusBadge, { type StatusTone } from '../ui/StatusBadge'
import { useUnsavedChangesPrompt } from '../ui/useUnsavedChangesPrompt'
import { formatBytes } from './mediaFormat'

const STATE_TONES: Record<UploadItemState, StatusTone> = {
  queued: 'muted',
  uploading: 'info',
  processing: 'info',
  ready: 'success',
  duplicate: 'neutral',
  failed: 'danger',
  rejected: 'danger',
}

/**
 * 上傳區：多檔選擇或拖放，逐檔顯示上傳進度、處理狀態與錯誤；
 * 上傳失敗可重新上傳、處理失敗可重試處理，失敗項可移除。
 */
export default function MediaUploader() {
  const queue = useUploadQueue()
  const inputId = useId()
  const hintId = useId()
  const [dragging, setDragging] = useState(false)

  const leavePrompt = useUnsavedChangesPrompt(queue.busy, '還有照片正在上傳或等待上傳，離開這個頁面會中斷上傳。')

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    queue.addFiles(Array.from(event.dataTransfer.files))
  }

  const hasFinished = queue.items.some((item) => item.state === 'ready' || item.state === 'duplicate')

  return (
    <section aria-labelledby={`${inputId}-title`} className="mb-6">
      <h2 id={`${inputId}-title`} className="sr-only">
        上傳照片
      </h2>
      <div
        onDragEnter={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) setDragging(false)
        }}
        onDrop={onDrop}
        className={`flex flex-col items-start gap-3 border-2 border-dashed p-4 transition-colors sm:flex-row sm:items-center sm:justify-between md:p-5 ${
          dragging ? 'border-vermilion bg-[#fbf0ee]' : 'border-line-strong bg-paper-2/50'
        }`}
      >
        <div>
          <p className="font-medium">拖放照片到這裡，或選擇檔案</p>
          <p id={hintId} className="text-[0.9375rem] text-ink-muted">
            {import.meta.env.VITE_PRIVATE_PREVIEW
              ? '私人預覽站僅上傳縮圖（長邊最多 960 像素），請自行保留原檔。'
              : '可一次選多張；接受 JPEG、PNG、WebP。原檔保留，網站只使用自動產生的縮圖。'}
          </p>
        </div>
        <label className="btn btn-primary btn-sm cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-vermilion">
          <input
            id={inputId}
            type="file"
            multiple
            accept={ACCEPT_ATTRIBUTE}
            aria-describedby={hintId}
            className="sr-only"
            onChange={(event) => {
              queue.addFiles(Array.from(event.target.files ?? []))
              // 清空後可再次選同一個檔案
              event.target.value = ''
            }}
          />
          <Upload size={18} aria-hidden="true" />
          上傳照片
        </label>
      </div>

      {leavePrompt.dialog}
      {queue.items.length > 0 && (
        <div className="mt-3 border border-line bg-paper">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
            <p className="text-[0.9375rem] font-medium">上傳清單</p>
            {hasFinished && (
              <button type="button" onClick={queue.clearFinished} className="text-sm text-vermilion underline-offset-4 hover:underline">
                清除已完成
              </button>
            )}
          </div>
          <ul aria-label="上傳清單" aria-live="polite" className="divide-y divide-line">
            {queue.items.map((item) => (
              <UploadRow
                key={item.key}
                item={item}
                onRetryUpload={() => queue.retryUpload(item)}
                onRetryProcessing={() => void queue.retryProcessing(item)}
                onRemove={() => queue.remove(item.key)}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function UploadRow({
  item,
  onRetryUpload,
  onRetryProcessing,
  onRemove,
}: {
  item: UploadItem
  onRetryUpload: () => void
  onRetryProcessing: () => void
  onRemove: () => void
}) {
  const name = item.file.name
  const retryUploadable = canRetryUpload(item)
  const canRemove = item.state === 'rejected' || item.state === 'failed' || item.state === 'queued'
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        {/* 名稱連結本身是 block＋truncate：點擊範圍等於看得到的寬度（檔名很長也不超出這一列），高度也有 24px 以上 */}
        <p className="truncate font-medium" title={name}>
          {item.mediaId && (item.state === 'ready' || item.state === 'duplicate' || item.state === 'failed') ? (
            <Link to={`/admin/media/${item.mediaId}`} className="block truncate underline decoration-gold underline-offset-4 hover:text-vermilion">
              {name}
            </Link>
          ) : (
            name
          )}
        </p>
        <p className="text-sm text-ink-muted">
          {formatBytes(item.file.size)}
          {item.message && <span className={item.state === 'failed' || item.state === 'rejected' ? 'text-vermilion' : ''}>・{item.message}</span>}
        </p>
        {item.state === 'uploading' && (
          <progress value={Math.round(item.progress * 100)} max={100} aria-label={`${name} 上傳進度`} className="mt-1 h-1.5 w-full accent-vermilion" />
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <StatusBadge tone={STATE_TONES[item.state]}>
          {UPLOAD_STATE_LABELS[item.state]}
          {item.state === 'uploading' && ` ${Math.round(item.progress * 100)}%`}
        </StatusBadge>
        {retryUploadable && (
          <button type="button" onClick={onRetryUpload} className="btn btn-sm btn-outline">
            <RotateCcw size={16} aria-hidden="true" />
            重試<span className="sr-only">上傳 {name}</span>
          </button>
        )}
        {item.state === 'failed' && (
          <button type="button" onClick={onRetryProcessing} className="btn btn-sm btn-outline">
            <RotateCcw size={16} aria-hidden="true" />
            重試<span className="sr-only">處理 {name}</span>
          </button>
        )}
        {canRemove && (
          <button type="button" onClick={onRemove} className="btn btn-sm btn-outline min-w-10 px-2" aria-label={`從清單移除 ${name}`}>
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </li>
  )
}
