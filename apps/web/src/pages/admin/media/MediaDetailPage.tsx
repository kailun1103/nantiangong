import { Link, useLocation, useParams } from 'react-router'
import { Download, ExternalLink, RotateCcw } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import { mediaOriginalUrl, mediaVariantUrl, type MediaDetail } from '../../../hooks/admin/media/api'
import { useMediaDetail, useMediaFacets, useRetryMedia } from '../../../hooks/admin/media/useMedia'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import QueryState from '../../../components/admin/ui/QueryState'
import StatusBadge from '../../../components/admin/ui/StatusBadge'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import { useToast } from '../../../components/admin/ui/useToast'
import MediaEditForm from '../../../components/admin/media/MediaEditForm'
import MediaLifecycleActions from '../../../components/admin/media/MediaLifecycleActions'
import MediaUsages from '../../../components/admin/media/MediaUsages'
import { MediaStatusBadge, MediaThumbnail } from '../../../components/admin/media/MediaBits'
import { formatBytes, formatDimensions } from '../../../components/admin/media/mediaFormat'

export function meta() {
  return adminMeta('照片詳細')
}

/** 衍生圖尺寸：小圖不放大，大尺寸規格可能與原圖同尺寸，相同尺寸只列一次 */
function variantSizes(media: MediaDetail): string {
  if (media.variants.length === 0) return '尚未產生'
  return [...new Set(media.variants.map((variant) => `${variant.width}×${variant.height}`))].join('、')
}

function readListSearch(state: unknown): string {
  if (typeof state !== 'object' || state === null || !('listSearch' in state)) return ''
  const value = state.listSearch
  return typeof value === 'string' && value.startsWith('?') ? value : ''
}

export default function MediaDetailPage() {
  const { id = '' } = useParams()
  const location = useLocation()
  const detail = useMediaDetail(id)
  const backTo = `/admin/media${readListSearch(location.state)}`

  return (
    <QueryState query={detail} loadingLabel="正在載入照片…" notFound={{ title: '找不到這張照片', backTo: '/admin/media', backLabel: '回到媒體庫' }}>
      {(media) => <MediaDetailView media={media} backTo={backTo} onReload={() => void detail.refetch()} />}
    </QueryState>
  )
}

function MediaDetailView({ media, backTo, onReload }: { media: MediaDetail; backTo: string; onReload: () => void }) {
  const admin = useCurrentAdmin()
  const facets = useMediaFacets()
  const retry = useRetryMedia()
  const toast = useToast()
  const isSupervisor = admin.role === 'SUPERVISOR'

  return (
    <>
      <AdminPageHeader
        title={media.title}
        back={{ to: backTo, label: '回到媒體庫' }}
        status={
          <span className="flex flex-wrap gap-2">
            <MediaStatusBadge status={media.status} />
            {media.trashedAt && <StatusBadge tone="muted">在回收桶</StatusBadge>}
          </span>
        }
        meta={
          <>
            最後更新 {formatAdminDateTime(media.updatedAt)}・{media.updatedBy?.displayName ?? '系統'}
          </>
        }
      />

      {media.status === 'FAILED' && (
        <div role="alert" className="mb-6 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          <p>處理失敗：{media.processingError ?? '原因不明'}。這張照片在處理完成前不會出現在選圖清單。</p>
          {retry.error && <p className="mt-1">重試失敗：{retry.error.message}</p>}
          <button
            type="button"
            disabled={retry.isPending}
            onClick={() =>
              retry.mutate(media.id, {
                onSuccess: (next) => {
                  if (next.status === 'READY') toast.success('處理完成')
                  else toast.error('仍然處理失敗', next.processingError ?? undefined)
                },
              })
            }
            className="btn btn-sm btn-outline mt-2"
          >
            <RotateCcw size={16} aria-hidden="true" />
            {retry.isPending ? '處理中…' : '重試'}
          </button>
        </div>
      )}
      {media.status === 'PROCESSING' && (
        <p role="status" className="mb-6 border-l-2 border-gold bg-paper-2 px-4 py-3 text-ink-soft">
          照片處理中，完成後會產生各尺寸縮圖。
          {media.canRetry && (
            <button type="button" onClick={() => retry.mutate(media.id)} disabled={retry.isPending} className="btn btn-sm btn-outline ml-3">
              重新處理
            </button>
          )}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <section aria-labelledby="media-preview-title" className="border border-line bg-paper p-4 md:p-5">
            <h2 id="media-preview-title" className="sr-only">
              預覽
            </h2>
            <div className="flex justify-center bg-paper-2">
              {media.previewUrl ? (
                <img src={media.previewUrl} alt={media.defaultAlt} className="block max-h-[28rem] max-w-full object-contain" />
              ) : (
                <span className="block aspect-[4/3] w-full">
                  <MediaThumbnail item={media} />
                </span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[0.9375rem]">
              {media.status === 'READY' && (
                <a href={mediaVariantUrl(media.id, 'w2400')} target="_blank" rel="noopener" className="inline-flex min-h-10 items-center gap-1 text-vermilion underline-offset-4 hover:underline">
                  <ExternalLink size={16} aria-hidden="true" />
                  檢視大圖<span className="sr-only">（另開分頁）</span>
                </a>
              )}
              {import.meta.env.VITE_PRIVATE_PREVIEW ? <span>預覽站僅保存縮圖</span> : <a href={mediaOriginalUrl(media.id)} download={media.originalFilename} className="inline-flex min-h-10 items-center gap-1 text-vermilion underline-offset-4 hover:underline">
                <Download size={16} aria-hidden="true" />
                下載原檔（{formatBytes(media.bytes)}）
              </a>}
            </div>
            <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[0.9375rem]">
              <dt className="text-ink-muted">原檔名</dt>
              <dd className="break-all">{media.originalFilename}</dd>
              <dt className="text-ink-muted">尺寸</dt>
              <dd>{formatDimensions(media.width, media.height)}</dd>
              <dt className="text-ink-muted">大小</dt>
              <dd>
                {formatBytes(media.bytes)}・{media.mime.replace('image/', '').toUpperCase()}
              </dd>
              <dt className="text-ink-muted">來源</dt>
              <dd>{media.source === 'IMPORT' ? '既有素材匯入（media:import）' : '後台上傳'}</dd>
              <dt className="text-ink-muted">建立者</dt>
              <dd>{media.createdBy?.displayName ?? '系統匯入'}</dd>
              <dt className="text-ink-muted">建立時間</dt>
              <dd>{formatAdminDateTime(media.createdAt)}</dd>
              <dt className="text-ink-muted">衍生圖</dt>
              <dd>{variantSizes(media)}</dd>
              <dt className="text-ink-muted">SHA-256</dt>
              <dd className="font-mono text-sm break-all text-ink-soft">{media.sha256}</dd>
            </dl>
          </section>

          <MediaUsages mediaId={media.id} />
          {isSupervisor && <MediaLifecycleActions media={media} />}
          {!isSupervisor && media.trashedAt && (
            <p className="text-[0.9375rem] text-ink-muted">這張照片在回收桶，需請管理員還原後才能再使用。</p>
          )}
        </div>

        <section className="min-w-0 border border-line bg-paper p-4 md:p-5">
          <MediaEditForm key={media.version} media={media} categories={facets.data?.categories ?? []} onReload={onReload} />
        </section>
      </div>
      <p className="mt-6">
        <Link to={backTo} className="text-ink-soft underline-offset-4 hover:text-vermilion hover:underline">
          回到媒體庫
        </Link>
      </p>
    </>
  )
}
