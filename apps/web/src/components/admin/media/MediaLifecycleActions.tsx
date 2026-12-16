import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ArchiveRestore, Trash2, XCircle } from 'lucide-react'
import type { MediaDetail } from '../../../hooks/admin/media/api'
import { usePurgeMedia, useRestoreMedia, useTrashMedia } from '../../../hooks/admin/media/useMedia'
import { ApiError } from '../../../lib/api/errors'
import ConfirmDialog from '../ui/ConfirmDialog'
import { useToast } from '../ui/useToast'

type Pending = 'trash' | 'purge' | null

function describeError(error: unknown, action: 'trash' | 'purge'): string {
  if (error instanceof ApiError) {
    if (error.code === 'MEDIA_IN_USE') {
      return action === 'trash'
        ? '這張照片仍在使用中，無法移到回收桶。請先到「使用位置」列出的內容改用其他照片（草稿與保留版本都算）。'
        : '這張照片仍在使用中，無法永久刪除。'
    }
    if (error.code === 'MAINTENANCE_LOCKED') return '備份或還原正在進行，暫時無法永久刪除，請稍後再試。'
    if (error.code === 'INVALID_TRANSITION') return error.message
    return error.message
  }
  return error instanceof Error ? error.message : '操作失敗，請稍後再試'
}

/** 管理員（SUPERVISOR）專用：移到回收桶、還原、永久刪除（需先在回收桶，並再次確認） */
export default function MediaLifecycleActions({ media }: { media: MediaDetail }) {
  const [pending, setPending] = useState<Pending>(null)
  const trash = useTrashMedia()
  const restore = useRestoreMedia()
  const purge = usePurgeMedia()
  const toast = useToast()
  const navigate = useNavigate()
  const inTrash = media.trashedAt !== null

  function close() {
    setPending(null)
    trash.reset()
    purge.reset()
  }

  return (
    <section aria-labelledby="media-lifecycle-title" className="border border-line bg-paper p-4 md:p-5">
      <h2 id="media-lifecycle-title" className="text-lg tracking-[0.06em]">
        回收與刪除
      </h2>
      <p className="mt-1 text-[0.9375rem] text-ink-muted">
        {inTrash
          ? import.meta.env.VITE_PRIVATE_PREVIEW
            ? '可還原這張照片，或永久刪除預覽站的縮圖。'
            : '這張照片在回收桶，不會出現在選圖清單。可以還原，或永久刪除原檔與所有縮圖（無法復原）。'
          : '沒有被任何內容使用的照片可以移到回收桶；回收後仍可還原。'}
      </p>
      {restore.error && (
        <p role="alert" className="mt-3 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          還原失敗：{describeError(restore.error, 'trash')}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {inTrash ? (
          <>
            <button
              type="button"
              disabled={restore.isPending}
              onClick={() =>
                restore.mutate(media.id, {
                  onSuccess: () => toast.success('已從回收桶還原'),
                })
              }
              className="btn btn-sm btn-outline"
            >
              <ArchiveRestore size={16} aria-hidden="true" />
              {restore.isPending ? '還原中…' : '還原'}
            </button>
            <button type="button" onClick={() => setPending('purge')} className="btn btn-sm btn-danger">
              <XCircle size={16} aria-hidden="true" />
              永久刪除
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setPending('trash')} className="btn btn-sm btn-outline">
            <Trash2 size={16} aria-hidden="true" />
            移到回收桶
          </button>
        )}
      </div>

      <ConfirmDialog
        open={pending === 'trash'}
        title="移到回收桶？"
        description={<p>「{media.title}」會從媒體庫與選圖清單移除，之後仍可還原。被內容使用中的照片無法移除。</p>}
        confirmLabel="移到回收桶"
        pending={trash.isPending}
        error={trash.error ? describeError(trash.error, 'trash') : undefined}
        onCancel={close}
        onConfirm={() =>
          trash.mutate(media.id, {
            onSuccess: () => {
              close()
              toast.success('已移到回收桶')
            },
          })
        }
      />
      <ConfirmDialog
        open={pending === 'purge'}
        tone="danger"
        title="永久刪除這張照片？"
        description={
          <p>
            「{media.title}」{import.meta.env.VITE_PRIVATE_PREVIEW ? '在預覽站的縮圖會被刪除，不影響本機原檔' : '的原檔與所有縮圖會被刪除'}，<strong>無法復原</strong>。刪除前會再次確認沒有內容使用。
          </p>
        }
        confirmLabel="永久刪除"
        pending={purge.isPending}
        error={purge.error ? describeError(purge.error, 'purge') : undefined}
        onCancel={close}
        onConfirm={() =>
          purge.mutate(media.id, {
            onSuccess: () => {
              setPending(null)
              toast.success('已永久刪除照片')
              void navigate('/admin/media?trashed=true', { replace: true })
            },
          })
        }
      />
    </section>
  )
}
