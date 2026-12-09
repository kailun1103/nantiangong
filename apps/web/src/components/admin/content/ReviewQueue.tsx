import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown, ChevronUp, Eye, Pencil, Upload } from 'lucide-react'
import QueryState from '../ui/QueryState'
import { formatAdminDateTime } from '../ui/format'
import { useToast } from '../ui/useToast'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import { fetchPublishCheck } from '../../../hooks/admin/content/api'
import { parsePublishCheck, type ContentListItem } from '../../../hooks/admin/content/parse'
import { useContentEntry, usePublishFromReview, useReviewQueue } from '../../../hooks/admin/content/useContent'
import { CONTENT_KIND_LABELS, editPath, previewPath, type ApiContentKind } from '../../../pages/admin/content/kinds'
import ContentStatusBadges from './ContentStatusBadges'
import PublishDialog from './PublishDialog'
import { KIND_DEFINITIONS } from './forms/definitions'
import PayloadDiff from './ui/PayloadDiff'

/**
 * 待審內容：列出送審中的草稿（送審版本即目前草稿），可展開比對草稿與公開版本、另開預覽；
 * 主管可直接發布（先顯示發布前檢查）。
 */
export default function ReviewQueue() {
  const query = useReviewQueue()
  const listRef = useRef<HTMLDivElement>(null)
  // 剛發布的項目：重新載入後會從清單移除，焦點跟著消失；記下位置以便移到下一筆
  const publishedRef = useRef<{ id: string; index: number } | null>(null)
  const items = query.data

  useEffect(() => {
    const published = publishedRef.current
    if (!published || !items) return
    if (items.some((item) => item.id === published.id)) {
      // 發布後仍在清單（重新載入已完成）就不再等待
      if (!query.isFetching) publishedRef.current = null
      return
    }
    publishedRef.current = null
    const active = document.activeElement
    if (active && active !== document.body) return
    const headings = listRef.current?.querySelectorAll<HTMLElement>('[data-review-heading]') ?? []
    const next = headings[Math.min(published.index, headings.length - 1)] ?? document.getElementById('admin-main')
    next?.focus({ preventScroll: false })
  }, [items, query.isFetching])

  return (
    <div ref={listRef}>
      <QueryState
        query={query}
        isEmpty={(items) => items.length === 0}
        emptyTitle="目前沒有待審內容"
        emptyDescription={<p>管理員在編輯頁按「送審」後，草稿會出現在這裡。送審後又修改的草稿需要重新送審。</p>}
        loadingLabel="正在載入待審內容…"
      >
        {(items) => (
          <ul className="flex flex-col gap-4">
            {items.map((item, index) => (
              <ReviewItem key={item.id} item={item} onPublished={() => (publishedRef.current = { id: item.id, index })} />
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  )
}

function ReviewItem({ item, onPublished }: { item: ContentListItem; onPublished: () => void }) {
  const admin = useCurrentAdmin()
  const toast = useToast()
  const detailId = useId()
  const [expanded, setExpanded] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const publish = usePublishFromReview(item.apiKind)
  const labels = KIND_DEFINITIONS[item.apiKind].fieldLabels
  const title = item.title || '未命名'
  const preview = previewPath(item.kind, item.id)

  async function confirmPublish() {
    const outcome = await publish.mutateAsync({
      id: item.id,
      expectedVersion: item.draftVersion,
    })
    onPublished()
    toast.success(outcome.unchanged ? '已是目前版本' : `已發布「${title}」`, outcome.message)
  }

  return (
    <li className="border border-line bg-white px-4 py-4 md:px-5">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-ink-muted">{CONTENT_KIND_LABELS[item.kind]}</p>
          <h2 data-review-heading tabIndex={-1} className="mt-0.5 text-lg font-semibold tracking-[0.04em] break-words">
            {title}
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <ContentStatusBadges status={item.status} />
          </div>
          <p className="mt-2 text-[0.9375rem] text-ink-soft">
            草稿 v{item.draftVersion}・最後編輯：{item.updatedByName ?? '系統'}，{formatAdminDateTime(item.updatedAt)}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <a href={preview} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
            <Eye size={16} aria-hidden="true" />
            預覽 {title}
            <span className="sr-only">（另開分頁）</span>
          </a>
          <Link to={editPath(item.kind, item.id)} className="btn btn-outline btn-sm">
            <Pencil size={16} aria-hidden="true" />
            編輯<span className="sr-only"> {title}</span>
          </Link>
          {admin.role === 'SUPERVISOR' && (
            <button type="button" onClick={() => setPublishing(true)} className="btn btn-primary btn-sm">
              <Upload size={16} aria-hidden="true" />
              發布 {title}
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        aria-controls={detailId}
        className="mt-3 inline-flex min-h-10 items-center gap-1 text-vermilion underline underline-offset-4"
      >
        {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        {expanded ? '收起差異' : '查看與公開版本的差異'}
        <span className="sr-only">（{title}）</span>
      </button>
      <div id={detailId} hidden={!expanded} className="mt-3">
        {expanded && <ReviewDiff apiKind={item.apiKind} id={item.id} />}
      </div>

      <PublishDialog
        open={publishing}
        itemTitle={title}
        draftVersion={item.draftVersion}
        everPublished={item.status.everPublished}
        fieldLabels={labels}
        loadPublishCheck={async () => parsePublishCheck(await fetchPublishCheck(item.apiKind, item.id), labels)}
        onPublish={confirmPublish}
        onClose={() => setPublishing(false)}
      />
    </li>
  )
}

function ReviewDiff<K extends ApiContentKind>({ apiKind, id }: { apiKind: K; id: string }) {
  const query = useContentEntry(apiKind, id)
  const labels = KIND_DEFINITIONS[apiKind].fieldLabels
  return (
    <QueryState query={query} loadingLabel="正在載入內容…">
      {(entry) => (
        <div className="bg-paper p-3 md:p-4">
          {entry.status.reviewRequestedAt && (
            <p className="mb-3 text-[0.9375rem] text-ink-soft">
              {entry.status.reviewRequestedByName ?? '管理員'}於 {formatAdminDateTime(entry.status.reviewRequestedAt)} 送審（草稿 v
              {entry.status.reviewRequestedVersion}）
            </p>
          )}
          <PayloadDiff
            before={entry.publishedPayload}
            after={entry.draft}
            labels={labels}
            beforeLabel={entry.publishedPayload ? '目前公開版本' : '尚未發布'}
            afterLabel="送審草稿"
            emptyText="送審草稿與目前公開版本相同。"
          />
        </div>
      )}
    </QueryState>
  )
}
