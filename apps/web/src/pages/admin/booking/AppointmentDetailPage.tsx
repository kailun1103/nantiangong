import { useState, type ReactNode } from 'react'
import { useLocation, useParams } from 'react-router'
import { AlertTriangle } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import { useAppointment, useAppointmentLogs } from '../../../hooks/admin/booking/useAppointments'
import { useCurrentAdmin } from '../../../hooks/admin/useCurrentAdmin'
import type { AppointmentDetail } from '../../../hooks/admin/booking/types'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import QueryState from '../../../components/admin/ui/QueryState'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import AppointmentActions from '../../../components/admin/booking/AppointmentActions'
import { focusRescheduleTrigger } from '../../../components/admin/booking/rescheduleTrigger'
import { AppointmentStatusBadge, AppointmentTime, PhoneLink, SlotTime, WaitingHint } from '../../../components/admin/booking/AppointmentBits'
import EraseDataPanel from '../../../components/admin/booking/EraseDataPanel'
import AppointmentTimeline from '../../../components/admin/booking/AppointmentTimeline'
import InternalNoteForm from '../../../components/admin/booking/InternalNoteForm'
import ReschedulePanel from '../../../components/admin/booking/ReschedulePanel'

export function meta() {
  return adminMeta('預約詳細')
}

function readListSearch(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'listSearch' in state && typeof state.listSearch === 'string') {
    return state.listSearch.startsWith('?') ? state.listSearch : ''
  }
  return ''
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-t border-line pt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-sans text-lg font-medium tracking-[0.04em]">{title}</h2>
        {aside}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Fields({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-[6.5rem_1fr] gap-x-4 gap-y-2">{children}</dl>
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  )
}

function Empty() {
  return <span className="text-ink-muted">未填寫</span>
}

function AppointmentView({ appointment }: { appointment: AppointmentDetail }) {
  const [rescheduling, setRescheduling] = useState(false)
  const isSupervisor = useCurrentAdmin().role === 'SUPERVISOR'
  const logs = useAppointmentLogs(appointment.id)
  const canReschedule = appointment.canReschedule
  // 申請時快照記的是整段時間（第一個時段開始 ～ 最後一個時段結束）
  const changedSinceCreated =
    appointment.snapshot.serviceName !== appointment.service.name ||
    Date.parse(appointment.snapshot.startsAt) !== Date.parse(appointment.slot.startsAt) ||
    Date.parse(appointment.snapshot.endsAt) !== Date.parse(appointment.endSlot.endsAt)

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-8">
        {rescheduling && canReschedule && (
          <ReschedulePanel
            appointment={appointment}
            onClose={() => {
              setRescheduling(false)
              focusRescheduleTrigger()
            }}
          />
        )}

        {appointment.waitingOverdue && (
          <p role="note" className="flex items-start gap-2 border-l-2 border-[#b07a1c] bg-[#fbf3e2] px-4 py-3 text-[#7a4f0f]">
            <AlertTriangle size={18} aria-hidden="true" className="mt-1 shrink-0" />
            <span>這筆申請待確認已超過 24 小時，名額仍保留中，請盡快聯繫民眾確認、改期或取消。系統不會自動取消。</span>
          </p>
        )}

        <Section title="目前安排">
          <Fields>
            <Field label="服務">{appointment.service.name}</Field>
            <Field label="時間">
              <AppointmentTime appointment={appointment} />
              {appointment.slotCount > 1 && <span className="block text-sm text-ink-muted">連續占用 {appointment.slotCount} 個時段，每個時段各占一個名額</span>}
            </Field>
            <Field label="狀態">
              <span className="inline-flex flex-wrap items-center gap-2">
                <AppointmentStatusBadge status={appointment.status} />
                {appointment.status === 'PENDING' && (
                  <WaitingHint status={appointment.status} createdAt={appointment.createdAt} overdue={appointment.waitingOverdue} />
                )}
              </span>
            </Field>
          </Fields>
        </Section>

        <Section title="申請內容">
          <Fields>
            {appointment.erasedAt ? (
              <Field label="個人資料">已於 {formatAdminDateTime(appointment.erasedAt)} 刪除</Field>
            ) : (
              <>
                <Field label="服務對象">{appointment.participantName}</Field>
                <Field label="聯絡電話">
                  <PhoneLink phone={appointment.phone} />
                </Field>
                <Field label="LINE ID">
                  {appointment.lineId ? (
                    <>
                      {appointment.lineId}
                      <span className="block text-sm text-ink-muted">供人工聯繫參考，系統不會自動傳送 LINE 訊息。</span>
                    </>
                  ) : (
                    <Empty />
                  )}
                </Field>
                <Field label="民眾備註">
                  {appointment.note ? <span className="whitespace-pre-wrap">{appointment.note}</span> : <Empty />}
                </Field>
              </>
            )}
            <Field label="申請時間">{formatAdminDateTime(appointment.createdAt)}</Field>
            <Field label="申請時服務">{appointment.snapshot.serviceName}</Field>
            <Field label="申請時時段">
              <SlotTime slot={appointment.snapshot} />
            </Field>
          </Fields>
          {changedSinceCreated && <p className="mt-2 text-[0.9375rem] text-ink-muted">目前安排與申請時不同（改期或服務改名），以「目前安排」為準。</p>}
        </Section>

        {!appointment.erasedAt && (
          <Section title="內部備註">
            <InternalNoteForm appointment={appointment} />
          </Section>
        )}

        <Section title="操作紀錄">
          <QueryState query={logs} loadingLabel="正在載入操作紀錄…">
            {(data) => <AppointmentTimeline logs={data} />}
          </QueryState>
        </Section>

        {!appointment.erasedAt && isSupervisor && (
          <Section title="刪除個人資料">
            <EraseDataPanel appointment={appointment} />
          </Section>
        )}
      </div>

      <aside aria-label="預約操作" className="order-first flex flex-col gap-4 lg:order-none">
        <div className="border border-line bg-paper-2/60 p-4 md:p-5 lg:sticky lg:top-6">
          <h2 className="font-sans text-lg font-medium tracking-[0.04em]">處理這筆預約</h2>
          <div className="mt-3">
            <AppointmentActions appointment={appointment} rescheduleOpen={rescheduling} onReschedule={() => setRescheduling((open) => !open)} />
          </div>
        </div>
      </aside>
    </div>
  )
}

export default function AppointmentDetailPage() {
  const { id = '' } = useParams()
  const location = useLocation()
  const query = useAppointment(id)
  // 最後處理人：取操作紀錄最後一筆（API 的預約資料沒有更新者欄位）
  const logs = useAppointmentLogs(id)
  const lastLog = logs.data?.at(-1)
  const lastActor = lastLog ? (lastLog.actor?.displayName ?? (lastLog.action === 'CREATED' ? '民眾（官網）' : '系統')) : null
  const back = { to: `/admin/appointments${readListSearch(location.state)}`, label: '回到預約列表' }
  const appointment = query.data

  return (
    <>
      <AdminPageHeader
        title={appointment ? `預約 ${appointment.reference}` : '預約詳細'}
        back={back}
        status={appointment && <AppointmentStatusBadge status={appointment.status} />}
        meta={
          appointment && (
            <>
              {appointment.participantName}・{appointment.service.name}・最後更新 {formatAdminDateTime(appointment.updatedAt)}
              {lastActor ? `（${lastActor}）` : ''}
            </>
          )
        }
      />
      <QueryState query={query} loadingLabel="正在載入預約…" notFound={{ title: '找不到這筆預約', backTo: back.to, backLabel: back.label }}>
        {(data) => <AppointmentView appointment={data} />}
      </QueryState>
    </>
  )
}
