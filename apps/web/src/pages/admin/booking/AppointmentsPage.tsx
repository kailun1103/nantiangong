import { Link, useLocation } from 'react-router'
import { adminMeta } from '../../../lib/seo'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import { useAppointmentList } from '../../../hooks/admin/booking/useAppointments'
import { useBookingServices } from '../../../hooks/admin/booking/useBookingServices'
import type { AppointmentListItem, AppointmentStatus } from '../../../hooks/admin/booking/types'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import DataTable, { type DataTableColumn } from '../../../components/admin/ui/DataTable'
import Pagination from '../../../components/admin/ui/Pagination'
import QueryState from '../../../components/admin/ui/QueryState'
import { formatAdminDateTime, formatCalendarDay } from '../../../components/admin/ui/format'
import type { ListParamsConfig } from '../../../components/admin/ui/listParams'
import { useListParams } from '../../../components/admin/ui/useListParams'
import AppointmentFilters, { type AppointmentFilterKey } from '../../../components/admin/booking/AppointmentFilters'
import { AppointmentStatusBadge, AppointmentTime, PhoneLink, WaitingHint } from '../../../components/admin/booking/AppointmentBits'
import ExportPanel from '../../../components/admin/booking/ExportPanel'
import { APPOINTMENT_STATUS_LABELS } from '../../../components/admin/booking/labels'

export function meta() {
  return adminMeta('預約管理')
}

const LIST_CONFIG = {
  filters: { from: '', to: '', status: '', serviceId: '', q: '', overdue: '' },
  sortKeys: ['startsAt', 'createdAt', 'updatedAt'],
  defaultSort: { key: 'startsAt', direction: 'asc' },
} satisfies ListParamsConfig<AppointmentFilterKey>

function isStatus(value: string): value is AppointmentStatus {
  return value in APPOINTMENT_STATUS_LABELS
}

export default function AppointmentsPage() {
  const admin = useCurrentAdmin()
  const location = useLocation()
  const list = useListParams(LIST_CONFIG)
  const query = useAppointmentList(list.query)
  const services = useBookingServices()
  const serviceOptions = (services.data ?? []).map((s) => ({ id: s.id, name: s.name }))

  // 返回列表時帶回目前的篩選、頁碼與排序
  const listSearch = location.search
  const detailState = { listSearch }

  const { filters } = list
  const scope: string[] = []
  if (filters.from || filters.to) {
    scope.push(`預約日期 ${filters.from ? formatCalendarDay(filters.from) : '不限'} 至 ${filters.to ? formatCalendarDay(filters.to) : '不限'}`)
  }
  if (isStatus(filters.status)) scope.push(`狀態：${APPOINTMENT_STATUS_LABELS[filters.status]}`)
  if (filters.serviceId) scope.push(`服務：${serviceOptions.find((s) => s.id === filters.serviceId)?.name ?? '指定服務'}`)
  if (filters.q) scope.push(`搜尋「${filters.q}」`)
  if (filters.overdue === 'true') scope.push('待確認超過 24 小時')

  // 匯出依目前篩選與排序，不分頁
  const exportQuery = Object.fromEntries(Object.entries(list.query).filter(([key]) => key !== 'page' && key !== 'pageSize'))

  /*
   * 桌面約 960px 寬的內容區要放下所有欄位而不橫向捲動：姓名與電話合併成一欄、等待提示放在狀態下方、
   * 最後更新放在申請時間下方；預約編號即為詳細頁連結，桌面不另放操作欄。手機卡片仍逐欄列出。
   */
  const columns: DataTableColumn<AppointmentListItem>[] = [
    {
      key: 'reference',
      header: '預約編號',
      className: 'whitespace-nowrap',
      cell: (row) => (
        <Link to={`/admin/appointments/${row.id}`} state={detailState} className="font-medium text-ink underline decoration-gold underline-offset-4 hover:text-vermilion">
          {row.reference}
        </Link>
      ),
    },
    {
      key: 'person',
      header: '服務對象／電話',
      hideOnCard: true,
      className: 'min-w-[8.5rem]',
      cell: (row) => (
        <div className="flex flex-col items-start">
          <span className="break-words">{row.participantName}</span>
          <PhoneLink phone={row.phone} className="whitespace-nowrap" />
        </div>
      ),
    },
    { key: 'phone', header: '聯絡電話', hideOnTable: true, cell: (row) => <PhoneLink phone={row.phone} /> },
    { key: 'service', header: '服務', className: 'min-w-[6.5rem]', cell: (row) => row.service.name },
    { key: 'startsAt', header: '預約時間', sortKey: 'startsAt', className: 'min-w-[8.5rem]', cell: (row) => <AppointmentTime appointment={row} /> },
    {
      key: 'status',
      header: '狀態',
      className: 'min-w-[7.5rem]',
      cell: (row) => (
        <div className="flex flex-col items-start gap-1">
          <AppointmentStatusBadge status={row.status} />
          {row.status === 'PENDING' && (
            <span className="text-sm">
              <WaitingHint status={row.status} createdAt={row.createdAt} overdue={row.waitingOverdue} />
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'createdAt',
      header: '申請時間',
      sortKey: 'createdAt',
      className: 'min-w-[8.5rem]',
      cell: (row) => (
        <div className="flex flex-col">
          <span>{formatAdminDateTime(row.createdAt)}</span>
          <span className="text-sm text-ink-muted">最後更新 {formatAdminDateTime(row.updatedAt)}</span>
        </div>
      ),
    },
  ]

  return (
    <>
      <AdminPageHeader
        title="預約管理"
        description="民眾送出的申請會先占用名額並標示「待確認」，請以電話或 LINE 聯繫後在詳細頁確認、改期或取消。等待超過 24 小時會提醒，但不會自動取消。"
      />

      <AppointmentFilters
        values={filters}
        services={serviceOptions}
        active={list.hasActiveFilters}
        onChange={(values) => list.setFilters(values)}
        onClear={list.clearFilters}
      />

      {admin.role === 'SUPERVISOR' && <ExportPanel scope={scope} query={exportQuery} total={query.data?.meta.total} />}

      <QueryState
        query={query}
        isEmpty={(data) => data.items.length === 0}
        filtered={list.hasActiveFilters}
        onClearFilters={list.clearFilters}
        emptyTitle="目前沒有預約"
        emptyDescription={<p>民眾在官網送出申請後會出現在這裡。若一直沒有申請，請確認服務已開放預約並有可預約的時段。</p>}
        emptyAction={
          <Link to="/admin/slots" className="btn btn-outline btn-sm">
            查看時段設定
          </Link>
        }
        loadingLabel="正在載入預約…"
      >
        {(data) => (
          <>
            <DataTable
              caption="預約列表"
              columns={columns}
              rows={data.items}
              getRowKey={(row) => row.id}
              cardTitle={(row) => (
                <Link to={`/admin/appointments/${row.id}`} state={detailState} className="underline decoration-gold underline-offset-4 hover:text-vermilion">
                  {row.participantName}
                  <span className="sr-only">，預約編號 {row.reference}</span>
                </Link>
              )}
              actionsOnTable={false}
              actions={(row) => (
                <Link to={`/admin/appointments/${row.id}`} state={detailState} className="btn btn-outline btn-sm">
                  查看與處理<span className="sr-only">預約 {row.reference}</span>
                </Link>
              )}
              sort={list.sort}
              onSortChange={list.setSort}
            />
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
