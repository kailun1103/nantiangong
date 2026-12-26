import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Eye, ListOrdered, Plus, Trash2 } from 'lucide-react'
import type { Route } from './+types/ContentListPage'
import { adminMeta } from '../../../lib/seo'
import { getErrorMessage, isForbidden } from '../../../lib/api/errors'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import { fetchAllContent, type ContentListQuery } from '../../../hooks/admin/content/api'
import type { ContentListItem } from '../../../hooks/admin/content/parse'
import { useContentList, useDuplicateContent, usePublishOrder } from '../../../hooks/admin/content/useContent'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import DataTable, { type DataTableColumn } from '../../../components/admin/ui/DataTable'
import NotFoundState from '../../../components/admin/ui/NotFoundState'
import Pagination from '../../../components/admin/ui/Pagination'
import QueryState from '../../../components/admin/ui/QueryState'
import { formatAdminDateTime, formatCalendarDay } from '../../../components/admin/ui/format'
import type { ListParamsConfig, ListParams } from '../../../components/admin/ui/listParams'
import { useListParams } from '../../../components/admin/ui/useListParams'
import { useToast } from '../../../components/admin/ui/useToast'
import ContentListFilters, { type ContentFilterKey } from '../../../components/admin/content/ContentListFilters'
import ContentStatusBadges from '../../../components/admin/content/ContentStatusBadges'
import DeleteContentDialog, { type DeleteContentTarget } from '../../../components/admin/content/DeleteContentDialog'
import PublishOrderDialog, { type OrderItem } from '../../../components/admin/content/PublishOrderDialog'
import { DEITY_CATEGORIES, DEITY_CATEGORY_LABELS } from '../../../components/admin/content/model/payloads'
import { API_KIND_OF, CONTENT_ITEM_LABELS, CONTENT_KIND_LABELS, contentKindFromPath, editPath, previewPath, type ContentKind } from './kinds'

/* 多筆內容列表（活動、服務、神明、道長）；種類取自網址 */

const siteName = import.meta.env.VITE_PRIVATE_PREVIEW ? '私人預覽站' : '官網'

function titleFor(pathname: string): string {
  const kind = contentKindFromPath(pathname)
  return kind ? CONTENT_KIND_LABELS[kind] : '內容列表'
}

export function meta({ location }: Route.MetaArgs) {
  return adminMeta(titleFor(location.pathname))
}

const FILTERS: Record<ContentFilterKey, string> = { q: '', status: '', draft: '', archived: '', category: '', dateFrom: '', dateTo: '' }

const LIST_CONFIGS: Record<ContentKind, ListParamsConfig<ContentFilterKey>> = {
  events: { filters: FILTERS, sortKeys: ['date', 'title', 'updatedAt', 'order'], defaultSort: { key: 'date', direction: 'desc' } },
  services: { filters: FILTERS, sortKeys: ['order', 'title', 'updatedAt'], defaultSort: { key: 'order', direction: 'asc' } },
  deities: { filters: FILTERS, sortKeys: ['order', 'title', 'updatedAt'], defaultSort: { key: 'order', direction: 'asc' } },
  priests: { filters: FILTERS, sortKeys: ['order', 'title', 'updatedAt'], defaultSort: { key: 'order', direction: 'asc' } },
}

const TITLE_HEADER: Record<ContentKind, string> = { events: '標題', services: '服務名稱', deities: '神明名稱', priests: '姓名' }

/** 網址上的篩選 → API 查詢參數（舊連結的 ?draft=review「待審」已取消，直接忽略） */
function toApiQuery(params: ListParams<ContentFilterKey>): ContentListQuery {
  const { filters, sort } = params
  const query: ContentListQuery = { page: params.page, pageSize: params.pageSize }
  if (filters.q) query.q = filters.q
  if (filters.status === 'PUBLISHED' || filters.status === 'UNPUBLISHED') query.status = filters.status
  if (filters.draft === 'changes') query.hasUnpublishedChanges = true
  if (filters.archived === 'true') query.archived = true
  const category = DEITY_CATEGORIES.find((value) => value === filters.category)
  if (category) query.category = category
  if (filters.dateFrom) query.dateFrom = filters.dateFrom
  if (filters.dateTo) query.dateTo = filters.dateTo
  if (sort && (sort.key === 'order' || sort.key === 'updatedAt' || sort.key === 'title' || sort.key === 'date')) {
    query.sort = sort.key
    query.order = sort.direction
  }
  return query
}

export default function ContentListPage() {
  const { pathname } = useLocation()
  const kind = contentKindFromPath(pathname)
  if (!kind) return <NotFoundState backTo="/admin" backLabel="回到後台首頁" />
  return <ContentList key={kind} kind={kind} />
}

function ContentList({ kind }: { kind: ContentKind }) {
  const admin = useCurrentAdmin()
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const apiKind = API_KIND_OF[kind]
  const list = useListParams(LIST_CONFIGS[kind])
  // 只認得的草稿篩選才算數：舊連結的 ?draft=review 視同沒有篩選，下拉選單顯示「全部」
  const filters = list.filters.draft === 'changes' ? list.filters : { ...list.filters, draft: '' }
  const filtersActive = (Object.keys(FILTERS) as ContentFilterKey[]).some((key) => filters[key] !== FILTERS[key])
  const query = useContentList(apiKind, toApiQuery(list))
  const duplicate = useDuplicateContent(apiKind)
  const reorder = usePublishOrder(apiKind)
  const [order, setOrder] = useState<{ published: OrderItem[]; unpublished: OrderItem[]; versions: Map<string, number> } | null>(null)
  const [orderLoading, setOrderLoading] = useState(false)
  const [orderError, setOrderError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DeleteContentTarget | null>(null)
  // 剛刪除的列：在對話框關閉的同一次更新中先隱藏，不等列表重新取得（觸發按鈕已不在，焦點才會改到列表區）
  const [removedIds, setRemovedIds] = useState<ReadonlySet<string>>(() => new Set())
  const resultsRef = useRef<HTMLElement>(null)
  const kindLabel = CONTENT_KIND_LABELS[kind]
  const itemLabel = CONTENT_ITEM_LABELS[kind]
  const isSupervisor = admin.role === 'SUPERVISOR'
  // 進入編輯頁時帶著目前的篩選，返回時保留
  const linkState = { listSearch: location.search }
  const newPath = `/admin/content/${kind}/new`

  async function openOrder() {
    if (orderLoading) return
    setOrderLoading(true)
    setOrderError(null)
    try {
      const items = await queryClient.fetchQuery({
        queryKey: ['content', apiKind, 'order-source'],
        queryFn: ({ signal }) => fetchAllContent(apiKind, { sort: 'order', order: 'asc' }, signal),
        staleTime: 0,
      })
      const published = items.filter((item) => item.status.published).sort((a, b) => (a.publishedSortOrder ?? 0) - (b.publishedSortOrder ?? 0))
      const meta = (item: ContentListItem) => (kind === 'events' && item.date ? formatCalendarDay(item.date) : undefined)
      setOrder({
        published: published.map((item) => ({ id: item.id, title: item.title || `未命名${itemLabel}`, meta: meta(item) })),
        unpublished: items
          .filter((item) => !item.status.published)
          .map((item) => ({ id: item.id, title: item.title || `未命名${itemLabel}`, meta: meta(item) })),
        versions: new Map(items.map((item) => [item.id, item.draftVersion])),
      })
    } catch (error) {
      setOrderError(getErrorMessage(error))
    } finally {
      setOrderLoading(false)
    }
  }

  async function submitOrder(ids: string[]) {
    if (!order) return
    const result = await reorder.mutateAsync(ids.map((id) => ({ id, expectedVersion: order.versions.get(id) ?? 1 })))
    toast.success('已發布新順序', `${siteName}的${kindLabel}已依新順序顯示（共 ${result.publishedCount} 筆）。`)
  }

  async function duplicateEntry(row: ContentListItem) {
    try {
      const copy = await duplicate.mutateAsync(row.id)
      toast.success('已複製為新草稿', '請修改日期與內容後再發布。')
      navigate(editPath(kind, copy.id), { state: linkState })
    } catch (error) {
      toast.error('無法複製', isForbidden(error) ? '沒有權限執行這個操作。' : getErrorMessage(error))
    }
  }

  function handleDeleted(target: DeleteContentTarget) {
    setRemovedIds((ids) => new Set(ids).add(target.id))
    setDeleteTarget(null)
    // 刪掉本頁最後一筆：回到上一頁，不停在空白頁
    const remaining = (query.data?.items ?? []).filter((item) => item.id !== target.id && !removedIds.has(item.id))
    if (remaining.length === 0 && list.page > 1) list.setPage(list.page - 1)
  }

  const visibleItems = (items: ContentListItem[]) => (removedIds.size ? items.filter((item) => !removedIds.has(item.id)) : items)
  // 版本衝突後列表重新取得：對話框改用最新的草稿版本與標題
  const liveDeleteTarget = deleteTarget && (query.data?.items.find((item) => item.id === deleteTarget.id) ?? deleteTarget)

  const titleLink = (row: ContentListItem) => (
    <Link to={editPath(kind, row.id)} state={linkState} className="font-medium text-ink underline decoration-gold underline-offset-4 hover:text-vermilion">
      {row.title || `未命名${itemLabel}`}
    </Link>
  )

  const columns: DataTableColumn<ContentListItem>[] = [
    { key: 'title', header: TITLE_HEADER[kind], sortKey: 'title', cell: titleLink, hideOnCard: true },
    ...(kind === 'events'
      ? [
          {
            key: 'date',
            header: '活動日期',
            sortKey: 'date',
            cell: (row: ContentListItem) => (row.date ? formatCalendarDay(row.date) : <span className="text-ink-muted">未填</span>),
          },
        ]
      : []),
    ...(kind === 'deities'
      ? [{ key: 'category', header: '分類', cell: (row: ContentListItem) => (row.category ? DEITY_CATEGORY_LABELS[row.category] : '—') }]
      : []),
    { key: 'public', header: '公開狀態', cell: (row) => <ContentStatusBadges status={row.status} only="public" /> },
    { key: 'draft', header: '未發布修改', cell: (row) => <ContentStatusBadges status={row.status} only="draft" /> },
    {
      key: 'updatedAt',
      header: '最後編輯',
      sortKey: 'updatedAt',
      cell: (row) => (
        <span className="text-ink-soft">
          {row.updatedByName ?? '系統'}
          <span className="block text-sm">{formatAdminDateTime(row.updatedAt)}</span>
        </span>
      ),
    },
  ]

  return (
    <>
      <AdminPageHeader
        title={kindLabel}
        meta={
          kind === 'services' && (
            <>
              服務項目頁最上方的橫幅照片與文字，在
              <Link to="/admin/content/site-settings" className="text-vermilion underline underline-offset-4">
                網站資訊與 SEO
              </Link>
              修改。
            </>
          )
        }
        description={
          import.meta.env.VITE_PRIVATE_PREVIEW
            ? '編輯內容會先存成草稿。發布後，只有私人預覽站會更新。'
            : '編輯內容會先存成草稿，官網不會立即改變，發布後才會更新。已發布的內容可以繼續編輯新草稿，原本的公開內容不受影響。'
        }
        actions={
          <>
            {isSupervisor && (
              // 載入中不用 disabled：停用會讓按鈕失去焦點，對話框關閉後焦點就回不來
              <button
                type="button"
                onClick={() => void openOrder()}
                aria-disabled={orderLoading || undefined}
                aria-busy={orderLoading}
                className="btn btn-outline btn-sm aria-disabled:cursor-progress"
              >
                <ListOrdered size={16} aria-hidden="true" />
                {orderLoading ? '載入中…' : '發布排序'}
              </button>
            )}
            <Link to={newPath} state={linkState} className="btn btn-primary btn-sm">
              <Plus size={16} aria-hidden="true" />
              新增{itemLabel}
            </Link>
          </>
        }
      />

      {orderError && (
        <p role="alert" className="mb-6 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3">
          無法載入排序資料：{orderError}
        </p>
      )}

      <ContentListFilters
        values={filters}
        showCategory={kind === 'deities'}
        showDates={kind === 'events'}
        active={filtersActive}
        onChange={(values) => list.setFilters(values)}
        onClear={list.clearFilters}
      />

      {/* 刪除後該列消失，焦點移到這個區塊 */}
      <section ref={resultsRef} tabIndex={-1} aria-label={`${kindLabel}列表`} className="outline-none">
        <QueryState
          query={query}
          isEmpty={(data) => data.items.length === 0}
          filtered={filtersActive}
          onClearFilters={list.clearFilters}
          emptyTitle={`還沒有${itemLabel}`}
          emptyDescription={<p>新增後會先存成草稿，發布後才會出現在{siteName}。</p>}
          emptyAction={
            <Link to={newPath} state={linkState} className="btn btn-primary btn-sm">
              新增{itemLabel}
            </Link>
          }
          loadingLabel={`正在載入${kindLabel}…`}
        >
          {(data) => (
            <>
              <DataTable
                caption={`${kindLabel}列表`}
                columns={columns}
                rows={visibleItems(data.items)}
                getRowKey={(row) => row.id}
                cardTitle={titleLink}
                actions={(row) => (
                  // 最小寬度讓按鈕最多兩行（「編輯 預覽」／「複製為新草稿 刪除」），窄螢幕不會一顆一行
                  <div className="flex flex-wrap gap-2 md:min-w-[17rem] md:justify-end">
                    <Link to={editPath(kind, row.id)} state={linkState} className="btn btn-outline btn-sm">
                      編輯<span className="sr-only"> {row.title}</span>
                    </Link>
                    <a href={previewPath(kind, row.id)} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
                      <Eye size={16} aria-hidden="true" />
                      預覽<span className="sr-only"> {row.title || `未命名${itemLabel}`}（另開分頁）</span>
                    </a>
                    {kind === 'events' && (
                      <button type="button" onClick={() => void duplicateEntry(row)} disabled={duplicate.isPending} className="btn btn-outline btn-sm">
                        <Copy size={16} aria-hidden="true" />
                        複製為新草稿<span className="sr-only"> {row.title}</span>
                      </button>
                    )}
                    {/* 發布過的內容不能刪除，改用編輯頁的下架或封存 */}
                    {isSupervisor && !row.status.everPublished && (
                      <button type="button" onClick={() => setDeleteTarget(row)} className="btn btn-outline btn-sm text-vermilion hover:text-paper">
                        <Trash2 size={16} aria-hidden="true" />
                        刪除<span className="sr-only"> {row.title || `未命名${itemLabel}`}</span>
                      </button>
                    )}
                  </div>
                )}
                sort={list.sort}
                onSortChange={list.setSort}
              />
              <Pagination
                page={list.page}
                pageSize={list.pageSize}
                total={data.total - (data.items.length - visibleItems(data.items).length)}
                onPageChange={list.setPage}
                onPageSizeChange={list.setPageSize}
                className="mt-4"
              />
            </>
          )}
        </QueryState>
      </section>

      <PublishOrderDialog
        open={order !== null}
        kindLabel={kindLabel}
        published={order?.published ?? []}
        unpublished={order?.unpublished ?? []}
        onSubmit={submitOrder}
        onClose={() => setOrder(null)}
      />

      <DeleteContentDialog
        apiKind={apiKind}
        itemLabel={itemLabel}
        target={liveDeleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={handleDeleted}
        onStale={() => void query.refetch()}
        fallbackFocusRef={resultsRef}
      />
    </>
  )
}
