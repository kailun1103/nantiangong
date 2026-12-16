import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Filter, Search, X } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import type { AuditLog, AuditLogQuery } from '../../../hooks/admin/ops/api'
import { useAuditActors, useAuditLogs } from '../../../hooks/admin/ops/useOps'
import { useBookingServices } from '../../../hooks/admin/booking/useBookingServices'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import DataTable, { type DataTableColumn } from '../../../components/admin/ui/DataTable'
import Pagination from '../../../components/admin/ui/Pagination'
import QueryState from '../../../components/admin/ui/QueryState'
import StatusBadge, { type StatusTone } from '../../../components/admin/ui/StatusBadge'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import type { ListParamsConfig } from '../../../components/admin/ui/listParams'
import { useListParams } from '../../../components/admin/ui/useListParams'
import AuditChanges from '../../../components/admin/ops/AuditChanges'
import {
  ADMIN_AUDIT_CATEGORIES,
  AUDIT_CATEGORY_LABELS,
  AUDIT_CATEGORY_ORDER,
  actionLabel,
  isAuditCategory,
  resourceHref,
  resourceLabel,
  shortId,
} from '../../../components/admin/ops/auditFormat'

export function meta() {
  return adminMeta('操作紀錄')
}

type FilterName = 'category' | 'actorId' | 'resourceType' | 'resourceId' | 'dateFrom' | 'dateTo'

const LIST_CONFIG = {
  filters: { category: '', actorId: '', resourceType: '', resourceId: '', dateFrom: '', dateTo: '' },
} satisfies ListParamsConfig<FilterName>

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RESOURCE_TYPE_PATTERN = /^[a-z][a-z0-9_.-]{0,63}$/
const RESOURCE_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/

const CATEGORY_TONES: Partial<Record<string, StatusTone>> = {
  account: 'warning',
  auth: 'warning',
  maintenance: 'info',
  other: 'muted',
}

/** 網址上的篩選轉成 API 參數；格式不符的值不送出（避免整頁變成錯誤） */
function toQuery(list: ReturnType<typeof useListParams<FilterName>>): AuditLogQuery {
  const { category, actorId, resourceType, resourceId, dateFrom, dateTo } = list.filters
  return {
    page: list.page,
    pageSize: list.pageSize,
    ...(isAuditCategory(category) ? { category } : {}),
    ...(actorId === 'system' || UUID_PATTERN.test(actorId) ? { actorId } : {}),
    ...(RESOURCE_TYPE_PATTERN.test(resourceType) ? { resourceType } : {}),
    ...(RESOURCE_ID_PATTERN.test(resourceId) ? { resourceId } : {}),
    ...(DATE_PATTERN.test(dateFrom) ? { dateFrom } : {}),
    ...(DATE_PATTERN.test(dateTo) ? { dateTo } : {}),
  }
}

function ActorCell({ log }: { log: AuditLog }) {
  if (log.actor) return <span>{log.actor.displayName}</span>
  return <span className="text-ink-muted">{log.source === 'appointment_log' ? '民眾' : '系統'}</span>
}

export default function AuditPage() {
  const me = useCurrentAdmin()
  const list = useListParams(LIST_CONFIG)
  const [resourceText, setResourceText] = useState(list.filters.resourceId)
  const query = toQuery(list)
  const logs = useAuditLogs(query)
  const actors = useAuditActors()
  // 變更內容中的服務 id／代碼改顯示服務名稱；取不到清單時保留原值
  const bookingServices = useBookingServices()
  const serviceNames = useMemo(() => {
    const names = new Map<string, string>()
    for (const service of bookingServices.data ?? []) {
      names.set(service.id, service.name)
      names.set(service.code, service.name)
    }
    return names
  }, [bookingServices.data])
  // 已永久刪除的媒體沒有詳細頁：同一頁看得到「永久刪除媒體」紀錄時，該媒體的其他紀錄也不出連結
  const purgedMedia = useMemo(
    () => new Set((logs.data?.items ?? []).filter((log) => log.action === 'media.purged' && log.resourceId).map((log) => log.resourceId)),
    [logs.data],
  )
  const categories = import.meta.env.VITE_PRIVATE_PREVIEW
    ? AUDIT_CATEGORY_ORDER.filter((category) => ['appointment', 'slot', 'booking_service', 'account', 'content', 'media'].includes(category))
    : me.role === 'SUPERVISOR' ? AUDIT_CATEGORY_ORDER : ADMIN_AUDIT_CATEGORIES
  const { category, actorId, resourceType, resourceId, dateFrom, dateTo } = list.filters
  // 網址帶了這個角色看不到的類型（例如舊的一般管理員開 ?category=account）：下拉選單照實顯示並標示限管理員，
  // 不要退回顯示「全部類型」而和下方的無權限畫面不一致
  const restrictedCategory = isAuditCategory(category) && !categories.includes(category) ? category : null

  function submitResource(e: FormEvent) {
    e.preventDefault()
    list.setFilters({ resourceId: resourceText.trim(), ...(resourceText.trim() ? {} : { resourceType: '' }) })
  }

  function focusResource(log: AuditLog) {
    if (!log.resourceId) return
    setResourceText(log.resourceId)
    list.setFilters({ resourceType: log.resourceType, resourceId: log.resourceId })
  }

  function clearAll() {
    setResourceText('')
    list.clearFilters()
  }

  const columns: DataTableColumn<AuditLog>[] = [
    {
      key: 'createdAt',
      header: '時間（台北）',
      className: 'w-[11rem]',
      hideOnCard: true,
      cell: (log) => (
        <time dateTime={log.createdAt} className="whitespace-nowrap tabular-nums">
          {formatAdminDateTime(log.createdAt)}
        </time>
      ),
    },
    {
      key: 'action',
      header: '操作',
      cell: (log) => (
        <div className="flex flex-col items-start gap-1">
          <span className="font-medium">{actionLabel(log.action)}</span>
          <StatusBadge tone={CATEGORY_TONES[log.category] ?? 'neutral'}>{AUDIT_CATEGORY_LABELS[log.category]}</StatusBadge>
        </div>
      ),
    },
    {
      key: 'resource',
      header: '對象',
      cell: (log) => {
        const purged = log.resourceType === 'media_asset' && purgedMedia.has(log.resourceId)
        const href = purged ? null : resourceHref(log.resourceType, log.resourceId)
        const label = `${resourceLabel(log.resourceType)}${log.resourceId ? ` ${shortId(log.resourceId)}` : ''}${purged ? '（已永久刪除）' : ''}`
        const isFocused = log.resourceId !== null && log.resourceId === resourceId
        return (
          <div className="flex flex-col items-start gap-1">
            {href ? (
              <Link to={href} className="text-vermilion underline-offset-2 hover:underline" title={log.resourceId ?? undefined}>
                {label}
              </Link>
            ) : (
              <span title={log.resourceId ?? undefined}>{label}</span>
            )}
            {log.resourceId && !isFocused && (
              <button
                type="button"
                onClick={() => focusResource(log)}
                className="inline-flex min-h-8 items-center gap-1 text-sm text-ink-soft hover:text-vermilion"
              >
                <Filter size={14} aria-hidden="true" />
                只看此對象
                <span className="sr-only">（{label}）</span>
              </button>
            )}
          </div>
        )
      },
    },
    { key: 'actor', header: '操作者', cell: (log) => <ActorCell log={log} /> },
    { key: 'changes', header: '變更內容', cell: (log) => <AuditChanges changes={log.changes} names={serviceNames} /> },
  ]

  return (
    <>
      <AdminPageHeader
        title="操作紀錄"
        description={
          import.meta.env.VITE_PRIVATE_PREVIEW ? '查詢私人預覽站的內容、圖片及帳號操作。時間以台北時間顯示。' : <>
            查詢後台操作與預約處理紀錄，時間一律以台北時間顯示。紀錄只供查閱，不能編輯或刪除；不會記錄密碼、重設連結或 Cookie。
            {me.role !== 'SUPERVISOR' && '您的帳號是舊的一般管理員，只能查看預約、時段、預約服務、內容與媒體的紀錄；帳號、登入與維護紀錄限管理員查看。'}
          </>
        }
      />

      <section aria-labelledby="audit-filters" className="mb-6">
        <h2 id="audit-filters" className="sr-only">
          篩選條件
        </h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div>
            <label htmlFor="audit-category" className="font-medium">
              類型
            </label>
            <select
              id="audit-category"
              value={category}
              onChange={(e) => list.setFilter('category', e.target.value)}
              className="field mt-2"
            >
              <option value="">全部類型</option>
              {restrictedCategory && (
                <option value={restrictedCategory} disabled>
                  {AUDIT_CATEGORY_LABELS[restrictedCategory]}（限管理員）
                </option>
              )}
              {categories.map((value) => (
                <option key={value} value={value}>
                  {AUDIT_CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="audit-actor" className="font-medium">
              操作者
            </label>
            <select
              id="audit-actor"
              value={actorId}
              onChange={(e) => list.setFilter('actorId', e.target.value)}
              className="field mt-2"
            >
              <option value="">全部操作者</option>
              <option value="system">系統或民眾（無後台帳號）</option>
              {(actors.data ?? []).map((actor) => (
                <option key={actor.id} value={actor.id}>
                  {actor.displayName}
                </option>
              ))}
              {actorId && actorId !== 'system' && !actors.data?.some((actor) => actor.id === actorId) && (
                <option value={actorId}>指定帳號 {shortId(actorId)}</option>
              )}
            </select>
          </div>
          <div>
            <label htmlFor="audit-date-from" className="font-medium">
              起日
            </label>
            <input
              id="audit-date-from"
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(e) => list.setFilter('dateFrom', e.target.value)}
              className="field mt-2"
            />
          </div>
          <div>
            <label htmlFor="audit-date-to" className="font-medium">
              迄日
            </label>
            <input
              id="audit-date-to"
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(e) => list.setFilter('dateTo', e.target.value)}
              className="field mt-2"
            />
          </div>
        </div>

        <form onSubmit={submitResource} className="mt-4 flex flex-col gap-2 md:max-w-xl">
          <label htmlFor="audit-resource" className="font-medium">
            對象 ID
          </label>
          <div className="flex gap-2">
            <input
              id="audit-resource"
              type="search"
              value={resourceText}
              onChange={(e) => setResourceText(e.target.value)}
              aria-describedby="audit-resource-hint"
              className="field min-w-0 flex-1"
            />
            <button type="submit" className="btn btn-outline btn-sm shrink-0">
              <Search size={16} aria-hidden="true" />
              查詢
            </button>
          </div>
          <p id="audit-resource-hint" className="text-sm text-ink-muted">
            貼上預約、內容或媒體的 ID，可看到同一筆資料的完整時間軸；也可以在列表點「只看此對象」。
          </p>
        </form>

        {(resourceType || list.hasActiveFilters) && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {resourceType && resourceId && (
              <span className="inline-flex items-center gap-2 rounded-[2px] border border-line-strong bg-paper px-3 py-1 text-sm">
                對象：{resourceLabel(resourceType)} {shortId(resourceId)}
                <button
                  type="button"
                  onClick={() => {
                    setResourceText('')
                    list.setFilters({ resourceType: '', resourceId: '' })
                  }}
                  className="inline-flex size-6 items-center justify-center hover:text-vermilion"
                >
                  <X size={14} aria-hidden="true" />
                  <span className="sr-only">移除對象篩選</span>
                </button>
              </span>
            )}
            {list.hasActiveFilters && (
              <button type="button" onClick={clearAll} className="btn btn-outline btn-sm">
                清除篩選條件
              </button>
            )}
          </div>
        )}
      </section>

      <QueryState
        query={logs}
        isEmpty={(data) => data.items.length === 0}
        filtered={list.hasActiveFilters}
        onClearFilters={clearAll}
        emptyTitle="目前沒有操作紀錄"
        emptyDescription={<p>後台的新增、修改、發布與預約處理都會留下紀錄。</p>}
        loadingLabel="正在載入操作紀錄…"
      >
        {(data) => (
          <>
            <DataTable
              caption="操作紀錄（由新到舊）"
              columns={columns}
              rows={data.items}
              getRowKey={(log) => `${log.source}:${log.id}`}
              cardTitle={(log) => (
                <span className="flex flex-col gap-1">
                  <span>{actionLabel(log.action)}</span>
                  <span className="text-sm font-normal text-ink-muted">{formatAdminDateTime(log.createdAt)}</span>
                </span>
              )}
            />
            <Pagination
              className="mt-6"
              page={list.page}
              pageSize={list.pageSize}
              total={data.total}
              onPageChange={list.setPage}
              onPageSizeChange={list.setPageSize}
            />
          </>
        )}
      </QueryState>
    </>
  )
}
