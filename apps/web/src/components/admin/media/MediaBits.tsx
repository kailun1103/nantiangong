import { ImageOff, LoaderCircle } from 'lucide-react'
import type { MediaListItem, MediaStatus } from '../../../hooks/admin/media/api'
import StatusBadge from '../ui/StatusBadge'
import { MEDIA_STATUS_LABELS, MEDIA_STATUS_TONES } from './mediaFormat'

export function MediaStatusBadge({ status }: { status: MediaStatus }) {
  return <StatusBadge tone={MEDIA_STATUS_TONES[status]}>{MEDIA_STATUS_LABELS[status]}</StatusBadge>
}

export function UsageLabel({ count }: { count: number }) {
  return count > 0 ? <span>使用中 {count} 處</span> : <span className="text-ink-muted">未引用</span>
}

/** 縮圖：只載入 w400 衍生圖；尚未處理完成時顯示狀態圖示 */
export function MediaThumbnail({ item, className = '' }: { item: Pick<MediaListItem, 'thumbnailUrl' | 'status'>; className?: string }) {
  if (item.thumbnailUrl) {
    return <img src={item.thumbnailUrl} alt="" loading="lazy" decoding="async" className={`h-full w-full object-cover ${className}`} />
  }
  return (
    <span className={`flex h-full w-full items-center justify-center bg-paper-3 text-ink-muted ${className}`}>
      {item.status === 'PROCESSING' ? (
        <LoaderCircle size={24} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      ) : (
        <ImageOff size={24} aria-hidden="true" />
      )}
    </span>
  )
}
