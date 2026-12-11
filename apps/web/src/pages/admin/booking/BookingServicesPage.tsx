import { Link } from 'react-router'
import { adminMeta } from '../../../lib/seo'
import { useBookingServices } from '../../../hooks/admin/booking/useBookingServices'
import type { AdminBookingService } from '../../../hooks/admin/booking/types'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import DataTable, { type DataTableColumn } from '../../../components/admin/ui/DataTable'
import QueryState from '../../../components/admin/ui/QueryState'
import StatusBadge from '../../../components/admin/ui/StatusBadge'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import { PUBLIC_STATUS_LABELS, PUBLIC_STATUS_TONES } from '../../../components/admin/booking/labels'

export function meta() {
  return adminMeta('服務預約設定')
}

export default function BookingServicesPage() {
  const query = useBookingServices()

  const columns: DataTableColumn<AdminBookingService>[] = [
    {
      key: 'name',
      header: '服務',
      cell: (s) => (
        <Link to={`/admin/booking-services/${s.id}`} className="font-medium text-ink underline decoration-gold underline-offset-4 hover:text-vermilion">
          {s.name}
        </Link>
      ),
    },
    {
      key: 'public',
      header: '公開狀態',
      cell: (s) => <StatusBadge tone={PUBLIC_STATUS_TONES[s.publicStatus]}>{PUBLIC_STATUS_LABELS[s.publicStatus]}</StatusBadge>,
    },
    {
      key: 'booking',
      header: '線上預約',
      cell: (s) => (
        <div className="flex flex-col items-start gap-1">
          {s.bookingEnabled ? <StatusBadge tone="success">開啟</StatusBadge> : <StatusBadge tone="muted">關閉</StatusBadge>}
          {s.allowMultiSlot && <span className="text-sm text-ink-soft">可連續預約多個時段</span>}
        </div>
      ),
    },
    { key: 'special', header: '特殊日限制', cell: (s) => (s.specialDateOnly ? '僅特定日期' : '—') },
    {
      key: 'slots',
      header: '未來開放時段',
      align: 'end',
      cell: (s) => (
        // 只有數字時點擊區太窄（手機卡片約 10px 寬）：連「個時段」一起做成連結，高度至少 44px
        <Link to={`/admin/slots?view=list&serviceId=${s.id}`} className="text-link inline-flex min-h-11 items-center tabular-nums">
          {s.futureOpenSlotCount} 個時段
          <span className="sr-only">，查看「{s.name}」的時段</span>
        </Link>
      ),
    },
    { key: 'active', header: '未來有效預約', align: 'end', cell: (s) => s.futureActiveAppointmentCount },
    {
      key: 'updated',
      header: '最後更新',
      cell: (s) => (
        <span className="text-ink-soft">
          {formatAdminDateTime(s.updatedAt)}
        </span>
      ),
    },
  ]

  return (
    <>
      <AdminPageHeader
        title="服務預約設定"
        description="民眾要能線上申請，需同時符合：服務介紹已發布、預約開關開啟、有接受此服務的開放時段。這裡只調整預約政策；服務名稱、說明等介紹內容請到「服務介紹」修改並發布。"
      />
      <QueryState
        query={query}
        isEmpty={(data) => data.length === 0}
        emptyTitle="尚未建立任何服務"
        emptyDescription={<p>在「服務介紹」新增服務後，會自動建立對應的預約設定（預設關閉預約）。</p>}
        emptyAction={
          <Link to="/admin/content/services" className="btn btn-outline btn-sm">
            前往服務介紹
          </Link>
        }
        loadingLabel="正在載入服務…"
      >
        {(data) => (
          <DataTable
            caption="服務預約設定列表"
            columns={columns}
            rows={data}
            getRowKey={(s) => s.id}
            actions={(s) => (
              <>
                <Link to={`/admin/booking-services/${s.id}`} className="btn btn-outline btn-sm">
                  預約設定<span className="sr-only">：{s.name}</span>
                </Link>
                <Link to={`/admin/content/services/${s.contentEntryId}`} className="btn btn-outline btn-sm">
                  修改介紹<span className="sr-only">：{s.name}</span>
                </Link>
              </>
            )}
          />
        )}
      </QueryState>
    </>
  )
}
