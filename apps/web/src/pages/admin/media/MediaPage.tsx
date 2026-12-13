import { Link, useLocation, useSearchParams } from 'react-router'
import { Grid2x2, List } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import { toMediaQuery, type MediaListItem } from '../../../hooks/admin/media/api'
import { useMediaFacets, useMediaList } from '../../../hooks/admin/media/useMedia'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import DataTable, { type DataTableColumn } from '../../../components/admin/ui/DataTable'
import Pagination from '../../../components/admin/ui/Pagination'
import QueryState from '../../../components/admin/ui/QueryState'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import type { ListParamsConfig } from '../../../components/admin/ui/listParams'
import { useListParams } from '../../../components/admin/ui/useListParams'
import MediaFilters, { type MediaFilterKey } from '../../../components/admin/media/MediaFilters'
import MediaUploader from '../../../components/admin/media/MediaUploader'
import { MediaStatusBadge, MediaThumbnail, UsageLabel } from '../../../components/admin/media/MediaBits'
import { formatBytes, formatDimensions } from '../../../components/admin/media/mediaFormat'

export function meta() {
  return adminMeta('照片與媒體庫')
}

const LIST_CONFIG = {
  filters: { q: '', category: '', tag: '', status: '', usage: '', trashed: '' },
  sortKeys: ['createdAt', 'title', 'bytes'],
  defaultSort: { key: 'createdAt', direction: 'desc' },
} satisfies ListParamsConfig<MediaFilterKey>

type ViewMode = 'grid' | 'list'

export default function MediaPage() {
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const list = useListParams(LIST_CONFIG)
  const query = useMediaList(toMediaQuery(list.query))
  const facets = useMediaFacets()
  const inTrash = list.filters.trashed === 'true'
  const view: ViewMode = searchParams.get('view') === 'list' ? 'list' : 'grid'
  const detailState = { listSearch: location.search }

  // 篩選條件（不含回收桶分頁本身）是否有設定
  const filtered = Boolean(list.filters.q || list.filters.category || list.filters.tag || list.filters.status || list.filters.usage)

  function setView(next: ViewMode) {
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous)
        if (next === 'grid') params.delete('view')
        else params.set('view', next)
        return params
      },
      { replace: true, preventScrollReset: true },
    )
  }

  function clearFilters() {
    list.setFilters({ q: '', category: '', tag: '', status: '', usage: '' })
  }

  const detailLink = (item: MediaListItem, className = '') => (
    <Link
      to={`/admin/media/${item.id}`}
      state={detailState}
      className={`font-medium underline decoration-gold underline-offset-4 hover:text-vermilion ${className}`}
    >
      {item.title}
    </Link>
  )

  const columns: DataTableColumn<MediaListItem>[] = [
    {
      key: 'thumb',
      header: '縮圖',
      hideOnCard: true,
      cell: (item) => (
        <span className="block size-14 overflow-hidden bg-paper-2">
          <MediaThumbnail item={item} />
        </span>
      ),
    },
    { key: 'title', header: '名稱', sortKey: 'title', cell: (item) => <span className="break-all">{detailLink(item)}</span> },
    { key: 'status', header: '狀態', cell: (item) => <MediaStatusBadge status={item.status} /> },
    // 舊資料的 null 與「未分類」相同（API 篩選「未分類」也包含 null）
    { key: 'category', header: '分類', cell: (item) => item.category ?? <span className="text-ink-muted">未分類</span> },
    { key: 'size', header: '尺寸／大小', sortKey: 'bytes', cell: (item) => `${formatDimensions(item.width, item.height)}・${formatBytes(item.bytes)}` },
    { key: 'usage', header: '使用', cell: (item) => <UsageLabel count={item.usageCount} /> },
    { key: 'createdAt', header: '建立時間', sortKey: 'createdAt', cell: (item) => formatAdminDateTime(item.createdAt) },
  ]

  return (
    <>
      <AdminPageHeader
        title="照片與媒體庫"
        description="網站使用的照片集中在這裡管理。上傳後會自動轉正並產生各種尺寸的縮圖；在內容編輯頁選用時可再設定替代文字與焦點。"
      />

      <nav aria-label="媒體庫分頁" className="mb-4 flex gap-1 border-b border-line">
        <TabLink active={!inTrash} onClick={() => list.setFilter('trashed', '')}>
          媒體庫
        </TabLink>
        <TabLink active={inTrash} onClick={() => list.setFilter('trashed', 'true')}>
          回收桶
        </TabLink>
      </nav>

      {!inTrash && <MediaUploader />}
      {inTrash && (
        <p className="mb-4 border-l-2 border-gold bg-paper-2 px-4 py-3 text-ink-soft">
          回收桶內的照片不會出現在選圖清單。主管可以還原，或在詳細頁永久刪除（無法復原）。
        </p>
      )}

      <MediaFilters
        values={list.filters}
        categories={facets.data?.categories ?? []}
        tags={facets.data?.tags ?? []}
        active={filtered}
        onChange={(values) => list.setFilters(values)}
        onClear={clearFilters}
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[0.9375rem] text-ink-muted" aria-live="polite">
          {query.data ? `共 ${query.data.meta.total} 張` : ''}
        </p>
        <div role="group" aria-label="顯示方式" className="flex">
          <button
            type="button"
            aria-pressed={view === 'grid'}
            onClick={() => setView('grid')}
            className={`btn btn-sm min-w-11 px-3 ${view === 'grid' ? 'btn-primary' : 'btn-outline'}`}
          >
            <Grid2x2 size={16} aria-hidden="true" />
            <span className="max-sm:sr-only">網格</span>
          </button>
          <button
            type="button"
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
            className={`btn btn-sm min-w-11 px-3 ${view === 'list' ? 'btn-primary' : 'btn-outline'}`}
          >
            <List size={16} aria-hidden="true" />
            <span className="max-sm:sr-only">列表</span>
          </button>
        </div>
      </div>

      <QueryState
        query={query}
        isEmpty={(data) => data.items.length === 0}
        filtered={filtered}
        onClearFilters={clearFilters}
        emptyTitle={inTrash ? '回收桶是空的' : '媒體庫還沒有照片'}
        emptyDescription={inTrash ? undefined : <p>可用上方「上傳照片」加入，或由維護人員執行 media:import 匯入既有素材。</p>}
        loadingLabel="正在載入照片…"
      >
        {(data) => (
          <>
            {view === 'grid' ? (
              <ul aria-label="照片" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {data.items.map((item) => (
                  <li key={item.id} className="flex min-w-0 flex-col border border-line bg-paper">
                    <Link to={`/admin/media/${item.id}`} state={detailState} tabIndex={-1} aria-hidden="true" className="block aspect-square overflow-hidden bg-paper-2">
                      <MediaThumbnail item={item} />
                    </Link>
                    <div className="flex min-w-0 flex-1 flex-col gap-1 p-2.5">
                      {/* 名稱連結本身是 block＋truncate：點擊範圍等於看得到的寬度（不超出卡片），高度也有 24px 以上 */}
                      <p className="text-[0.9375rem]" title={item.title}>
                        {detailLink(item, 'block truncate')}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <MediaStatusBadge status={item.status} />
                        <UsageLabel count={item.usageCount} />
                      </div>
                      <p className="text-sm text-ink-muted">
                        {formatDimensions(item.width, item.height)}
                        {item.category && `・${item.category}`}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <DataTable
                caption="照片列表"
                columns={columns}
                rows={data.items}
                getRowKey={(item) => item.id}
                cardTitle={(item) => (
                  <span className="flex items-center gap-3">
                    <span className="block size-14 shrink-0 overflow-hidden bg-paper-2">
                      <MediaThumbnail item={item} />
                    </span>
                    <span className="min-w-0 break-all">{detailLink(item)}</span>
                  </span>
                )}
                sort={list.sort}
                onSortChange={list.setSort}
              />
            )}
            <Pagination
              page={list.page}
              pageSize={list.pageSize}
              total={data.meta.total}
              onPageChange={list.setPage}
              onPageSizeChange={list.setPageSize}
              className="mt-4"
            />
          </>
        )}
      </QueryState>
    </>
  )
}

function TabLink({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`-mb-px min-h-11 border-b-2 px-4 text-[0.9375rem] ${active ? 'border-vermilion font-medium text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}
    >
      {children}
    </button>
  )
}
