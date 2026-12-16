import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, CalendarPlus, CalendarRange, ClipboardList, Image, RefreshCw, Settings2, Upload } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import { useDashboard } from '../../../hooks/admin/booking/useDashboard'
import { usePendingChanges } from '../../../hooks/admin/content/usePendingChanges'
import { pendingItemTitle } from '../../../components/admin/content/publish-all/changeSummary'
import { CONTENT_KIND_LABELS, editPath, isSingletonKind } from '../content/kinds'
import type { AppointmentListItem, ContentKind, Dashboard, DashboardContentItem } from '../../../hooks/admin/booking/types'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import QueryState, { type QueryLike } from '../../../components/admin/ui/QueryState'
import LoadingState from '../../../components/admin/ui/LoadingState'
import StatePanel from '../../../components/admin/ui/StatePanel'
import { formatAdminDateTime, formatCalendarDay } from '../../../components/admin/ui/format'
import { AppointmentStatusBadge, WaitingHint } from '../../../components/admin/booking/AppointmentBits'
import { formatAppointmentTime } from '../../../components/admin/booking/labels'

export function meta() {
  return adminMeta('工作總覽')
}

/** 待確認超過 24 小時的列表網址（與列表頁 overdue=true 篩選一致，依送出時間由舊到新） */
const OVERDUE_LIST = '/admin/appointments?status=PENDING&overdue=true&sort=createdAt&order=asc'
const PENDING_LIST = '/admin/appointments?status=PENDING&sort=createdAt&order=asc'

/** 內容種類的名稱與編輯頁網址（多筆內容進該筆編輯頁；單筆內容進固定頁，並以種類名稱當標題） */
const CONTENT_KIND: Record<ContentKind, { label: string; singleton: boolean; editPath: (entryId: string) => string }> = {
  HOME: { label: '首頁', singleton: true, editPath: () => '/admin/content/home' },
  TEMPLE: { label: '宮廟沿革', singleton: true, editPath: () => '/admin/content/temple' },
  SITE_SETTINGS: { label: '網站資訊與 SEO', singleton: true, editPath: () => '/admin/content/site-settings' },
  SERVICE: { label: '服務介紹', singleton: false, editPath: (id) => `/admin/content/services/${id}` },
  EVENT: { label: '法會活動', singleton: false, editPath: (id) => `/admin/content/events/${id}` },
  DEITY: { label: '神明與護法', singleton: false, editPath: (id) => `/admin/content/deities/${id}` },
  PRIEST: { label: '道長', singleton: false, editPath: (id) => `/admin/content/priests/${id}` },
}

function StatTile({ to, label, value, hint, tone = 'neutral' }: { to: string; label: string; value: number; hint?: string; tone?: 'neutral' | 'warning' }) {
  return (
    <Link
      to={to}
      className={`flex flex-col gap-1 border p-4 transition-colors hover:border-ink ${tone === 'warning' && value > 0 ? 'border-[#e6d2a6] bg-[#fbf3e2]' : 'border-line bg-white'}`}
    >
      <span className="text-ink-soft">{label}</span>
      <span className={`font-serif text-3xl tabular-nums ${tone === 'warning' && value > 0 ? 'text-[#7a4f0f]' : 'text-ink'}`}>{value}</span>
      {hint && <span className="text-sm text-ink-muted">{hint}</span>}
    </Link>
  )
}

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border border-line p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-sans text-base font-medium tracking-[0.04em]">{title}</h3>
        {action}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  )
}

function AppointmentRows({ items, empty, showWaiting = false, timeOnly = false }: { items: AppointmentListItem[]; empty: string; showWaiting?: boolean; timeOnly?: boolean }) {
  if (items.length === 0) return <p className="text-ink-muted">{empty}</p>
  return (
    <ul className="divide-y divide-line border-y border-line">
      {items.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
          <span className="min-w-[7rem] tabular-nums text-ink-soft">{formatAppointmentTime(a, { withDate: !timeOnly })}</span>
          <Link to={`/admin/appointments/${a.id}`} className="font-medium text-ink underline decoration-gold underline-offset-4 hover:text-vermilion">
            {a.participantName}
            <span className="sr-only">，預約編號 {a.reference}</span>
          </Link>
          <span className="text-ink-soft">{a.serviceNameSnapshot}</span>
          <span className="ml-auto flex items-center gap-2">
            {showWaiting && a.status === 'PENDING' && <WaitingHint status={a.status} createdAt={a.createdAt} overdue={a.waitingOverdue} />}
            <AppointmentStatusBadge status={a.status} />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** 單一區塊失敗（另一區塊仍正常顯示） */
function SectionError({ message, onRetry }: { message: string; onRetry: () => unknown }) {
  return (
    <StatePanel
      role="alert"
      tone="danger"
      icon={<AlertTriangle size={28} />}
      title="這個區塊暫時無法載入"
      actions={
        <button type="button" onClick={() => onRetry()} className="btn btn-primary btn-sm">
          <RefreshCw size={16} aria-hidden="true" />
          重新載入
        </button>
      }
    >
      <p>{message}</p>
    </StatePanel>
  )
}

function BookingSection({ query }: { query: QueryLike<Dashboard> }) {
  return (
    <section aria-labelledby="overview-booking" className="flex flex-col gap-4">
      <h2 id="overview-booking" className="text-xl tracking-[0.06em]">
        預約
      </h2>
      <QueryState query={query} loadingLabel="正在載入預約摘要…">
        {({ appointments }) => {
          if (!appointments.data) return <SectionError message={appointments.error?.message ?? '預約摘要載入失敗。'} onRetry={query.refetch} />
          const data = appointments.data
          const todayList = `/admin/appointments?from=${data.today}&to=${data.today}&sort=startsAt&order=asc`
          return (
            <div className="flex flex-col gap-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <StatTile to={todayList} label="今天的預約" value={data.todayCount} hint={formatCalendarDay(data.today)} />
                <StatTile to={PENDING_LIST} label="待確認" value={data.pendingCount} hint="已占用名額，等待宮方確認" />
                <StatTile to={OVERDUE_LIST} label="等待逾 24 小時" value={data.overdueCount} hint="只提醒，不會自動取消" tone="warning" />
              </div>
              {data.overdueCount > 0 && (
                <p className="flex flex-wrap items-center gap-1.5 border border-[#e6d2a6] bg-[#fbf3e2] px-4 py-3 text-[#7a4f0f]">
                  <AlertTriangle size={16} aria-hidden="true" />
                  有 {data.overdueCount} 筆申請已等待超過 24 小時，名額仍保留中，請盡快聯繫民眾確認、改期或取消。
                  <Link to={OVERDUE_LIST} className="text-link">
                    查看這些申請
                  </Link>
                </p>
              )}
              <div className="grid gap-4 xl:grid-cols-2">
                <Panel
                  title="今天的預約"
                  action={
                    <Link to={todayList} className="text-link text-[0.9375rem]">
                      查看全部
                    </Link>
                  }
                >
                  <AppointmentRows items={data.todayItems} empty="今天沒有預約。" showWaiting timeOnly />
                </Panel>
                <Panel
                  title="近期已確認"
                  action={
                    <Link to={`/admin/appointments?status=CONFIRMED&from=${data.today}&sort=startsAt&order=asc`} className="text-link text-[0.9375rem]">
                      查看全部
                    </Link>
                  }
                >
                  <AppointmentRows items={data.upcomingConfirmed} empty="近期沒有已確認的預約。" />
                </Panel>
              </div>
            </div>
          )
        }}
      </QueryState>
    </section>
  )
}

function ContentRows({ items, empty, verb }: { items: DashboardContentItem[]; empty: string; verb: string }) {
  if (items.length === 0) return <p className="text-ink-muted">{empty}</p>
  return (
    <ul className="divide-y divide-line border-y border-line">
      {items.map((item) => {
        const kind = CONTENT_KIND[item.kind]
        return (
          <li key={`${item.kind}-${item.entryId}`} className="py-2.5">
            <Link to={kind.editPath(item.entryId)} className="font-medium text-ink underline decoration-gold underline-offset-4 hover:text-vermilion">
              {kind.singleton ? kind.label : item.title}
            </Link>
            <span className="block text-sm text-ink-muted">
              {kind.singleton ? '' : `${kind.label}・`}
              {verb} <time dateTime={item.at}>{formatAdminDateTime(item.at)}</time>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function ContentSection({ query }: { query: QueryLike<Dashboard> }) {
  return (
    <section aria-labelledby="overview-content" className="flex flex-col gap-4">
      <h2 id="overview-content" className="text-xl tracking-[0.06em]">
        網站內容
      </h2>
      <div className="grid gap-4 xl:grid-cols-2">
        <PendingChangesPanel />
        <QueryState query={query} loadingLabel="正在載入內容摘要…">
          {({ content }) => {
            if (!content.data) return <SectionError message={content.error?.message ?? '內容摘要載入失敗。'} onRetry={query.refetch} />
            return (
              <Panel title="近期發布">
                <ContentRows items={content.data.recentPublished} empty="近期沒有發布紀錄。" verb="發布" />
              </Panel>
            )
          }}
        </QueryState>
      </div>
    </section>
  )
}

/** 待發布顯示前幾筆，其餘到「發布變更」頁查看 */
const PENDING_PREVIEW_COUNT = 5

/** 還沒發布的修改（與頂列「發布變更」共用同一份資料） */
function PendingChangesPanel() {
  const pending = usePendingChanges()
  const items = pending.data?.items
  return (
    <Panel
      title={items ? `待發布（${items.length}）` : '待發布'}
      action={
        <Link to="/admin/publish" className="text-link text-[0.9375rem]">
          前往發布變更
        </Link>
      }
    >
      {items ? (
        items.length === 0 ? (
          <p className="text-ink-muted">全部已發布，目前沒有還沒發布的修改。</p>
        ) : (
          <>
            <ul className="divide-y divide-line border-y border-line">
              {items.slice(0, PENDING_PREVIEW_COUNT).map((item) => (
                <li key={`${item.apiKind}-${item.id}`} className="py-2.5">
                  <Link to={editPath(item.kind, item.id)} className="font-medium text-ink underline decoration-gold underline-offset-4 hover:text-vermilion">
                    {pendingItemTitle(item)}
                  </Link>
                  <span className="block text-sm text-ink-muted">
                    {isSingletonKind(item.kind) ? '' : `${CONTENT_KIND_LABELS[item.kind]}・`}
                    {item.status.everPublished ? '修改' : '新增'}於 <time dateTime={item.updatedAt}>{formatAdminDateTime(item.updatedAt)}</time>
                  </span>
                </li>
              ))}
            </ul>
            {items.length > PENDING_PREVIEW_COUNT && (
              <p className="mt-2 text-[0.9375rem] text-ink-soft">另有 {items.length - PENDING_PREVIEW_COUNT} 項，請到「發布變更」查看。</p>
            )}
          </>
        )
      ) : pending.error ? (
        <SectionError message="待發布的內容暫時無法載入。" onRetry={pending.refetch} />
      ) : (
        <LoadingState label="正在載入待發布的內容…" className="min-h-24" />
      )}
    </Panel>
  )
}

const SHORTCUTS = [
  { to: '/admin/appointments', label: '預約管理', icon: ClipboardList },
  { to: '/admin/slots/new', label: '新增時段', icon: CalendarPlus },
  { to: '/admin/slots', label: '時段設定', icon: CalendarRange },
  { to: '/admin/booking-services', label: '服務預約設定', icon: Settings2 },
  { to: '/admin/publish', label: '發布變更', icon: Upload },
  { to: '/admin/media', label: '照片與媒體庫', icon: Image },
]

export default function OverviewPage() {
  const admin = useCurrentAdmin()
  const dashboard = useDashboard()
  return (
    <>
      <AdminPageHeader title="工作總覽" description={`${admin.displayName}，您好。以下是今天需要處理的預約與內容。`} />
      <div className="flex flex-col gap-10">
        <BookingSection query={dashboard} />
        <ContentSection query={dashboard} />
        <section aria-labelledby="overview-shortcuts">
          <h2 id="overview-shortcuts" className="text-xl tracking-[0.06em]">
            常用入口
          </h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {SHORTCUTS.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <Link to={to} className="flex min-h-14 items-center gap-2 border border-line bg-white px-3 py-3 hover:border-ink">
                  <Icon size={18} aria-hidden="true" className="shrink-0 text-vermilion" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  )
}
