import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { adminMeta } from '../../../lib/seo'
import { ApiError } from '../../../lib/api/errors'
import { formatDate } from '../../../lib/date'
import { useBookingServices } from '../../../hooks/admin/booking/useBookingServices'
import { useRefreshSlot, useSlot, useUpdateSlot } from '../../../hooks/admin/booking/useSlots'
import type { AdminBookingService, AdminSlotDetail } from '../../../hooks/admin/booking/types'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import QueryState from '../../../components/admin/ui/QueryState'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import { useToast } from '../../../components/admin/ui/useToast'
import { useUnsavedChangesPrompt } from '../../../components/admin/ui/useUnsavedChangesPrompt'
import { AppointmentStatusBadge } from '../../../components/admin/booking/AppointmentBits'
import SlotCopyPanel from '../../../components/admin/booking/SlotCopyPanel'
import SlotForm from '../../../components/admin/booking/SlotForm'
import { SlotOpenBadge, SlotUsage } from '../../../components/admin/booking/SlotBits'
import { STALE_MESSAGE, bookingErrorMessage, isStaleError } from '../../../components/admin/booking/bookingErrors'
import { formatClockRange } from '../../../components/admin/booking/labels'
import { mapSlotFieldErrors, slotToForm, toUpdateSlotInput, type SlotFormErrors } from '../../../components/admin/booking/slotFormModel'
import { monthOf, slotClock } from '../../../components/admin/booking/slotUtils'

export function meta() {
  return adminMeta('時段詳細')
}

function SlotEditor({ slot, services }: { slot: AdminSlotDetail; services: AdminBookingService[] }) {
  const toast = useToast()
  const update = useUpdateSlot(slot.id)
  const refresh = useRefreshSlot(slot.id)
  const [formKey, setFormKey] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [serverErrors, setServerErrors] = useState<SlotFormErrors>({})
  const [serverMessage, setServerMessage] = useState<string | undefined>()
  const [stale, setStale] = useState(false)
  const { dialog } = useUnsavedChangesPrompt(dirty)

  function reloadLatest() {
    setStale(false)
    setDirty(false)
    setServerErrors({})
    setServerMessage(undefined)
    setFormKey((k) => k + 1)
  }

  return (
    <section aria-labelledby="slot-edit-title" className="border border-line p-4 md:p-6">
      <h2 id="slot-edit-title" className="font-sans text-lg font-medium tracking-[0.04em]">
        時段設定
      </h2>
      {stale && (
        <div role="alert" className="mt-3 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          <p>{STALE_MESSAGE} 您的修改仍保留在表單中，尚未儲存。</p>
          <button type="button" onClick={reloadLatest} className="btn btn-outline btn-sm mt-2">
            捨棄修改，載入最新設定
          </button>
        </div>
      )}
      <div className="mt-4">
        <SlotForm
          key={formKey}
          initial={slotToForm(slot)}
          slot={slot}
          services={services}
          pending={update.isPending}
          serverErrors={serverErrors}
          serverMessage={serverMessage}
          submitLabel="儲存設定"
          onDirtyChange={setDirty}
          onSubmit={(values) => {
            setServerErrors({})
            setServerMessage(undefined)
            update.mutate(
              toUpdateSlotInput(slot, values),
              {
                onSuccess: () => {
                  toast.success('已儲存時段設定')
                  setStale(false)
                  setDirty(false)
                  setFormKey((k) => k + 1)
                },
                onError: (error) => {
                  if (isStaleError(error)) {
                    setStale(true)
                    void refresh()
                    return
                  }
                  if (error instanceof ApiError && error.code === 'SLOT_OVERLAP') {
                    setServerErrors({ start: bookingErrorMessage(error) })
                    return
                  }
                  const mapped = error instanceof ApiError ? mapSlotFieldErrors(error.fieldErrors) : {}
                  if (Object.keys(mapped).length > 0) setServerErrors(mapped)
                  else setServerMessage(bookingErrorMessage(error))
                },
              },
            )
          }}
        />
      </div>
      {dialog}
    </section>
  )
}

function SlotView({ slot }: { slot: AdminSlotDetail }) {
  const services = useBookingServices()
  const hasMultiSlot = slot.activeAppointments.some((a) => a.slotCount > 1)
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="slot-usage-title" className="border border-line bg-paper-2/50 p-4 md:p-6">
        <h2 id="slot-usage-title" className="font-sans text-lg font-medium tracking-[0.04em]">
          使用情形
        </h2>
        <p className="mt-2">
          已預約／名額：<SlotUsage slot={slot} />
          <span className="ml-3">
            <SlotOpenBadge isOpen={slot.isOpen} />
          </span>
        </p>
        {hasMultiSlot && <p className="mt-2 text-[0.9375rem] text-ink-muted">連續預約多個時段的申請，在涵蓋的每個時段都各占一個名額，所以也會列在這裡。</p>}
        {slot.activeAppointments.length > 0 ? (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {slot.activeAppointments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <Link to={`/admin/appointments/${a.id}`} className="text-link">
                  {a.reference} {a.participantName}
                </Link>
                <span className="tabular-nums text-ink-soft">{formatClockRange(a.startTime, a.endTime, a.slotCount)}</span>
                <span className="text-ink-soft">{a.serviceName}</span>
                <AppointmentStatusBadge status={a.status} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-ink-soft">目前沒有占用名額的預約。</p>
        )}
      </section>

      <QueryState query={services} loadingLabel="正在載入服務…">
        {(list) => <SlotEditor slot={slot} services={list} />}
      </QueryState>

      <SlotCopyPanel source={slot} />
    </div>
  )
}

export default function SlotDetailPage() {
  const { id = '' } = useParams()
  const query = useSlot(id)
  const slot = query.data
  const clock = slot ? slotClock(slot) : null
  const back = clock
    ? { to: `/admin/slots?day=${clock.date}&month=${monthOf(clock.date)}`, label: '回到時段設定' }
    : { to: '/admin/slots', label: '回到時段設定' }

  return (
    <>
      <AdminPageHeader
        title={clock ? `時段 ${formatDate(clock.date)} ${clock.start}–${clock.end}` : '時段詳細'}
        back={back}
        status={slot && <SlotOpenBadge isOpen={slot.isOpen} />}
        meta={slot && `最後更新 ${formatAdminDateTime(slot.updatedAt)}${slot.updatedBy ? `（${slot.updatedBy.displayName}）` : ''}`}
      />
      <QueryState query={query} loadingLabel="正在載入時段…" notFound={{ title: '找不到這個時段', backTo: '/admin/slots', backLabel: '回到時段設定' }}>
        {(data) => <SlotView slot={data} />}
      </QueryState>
    </>
  )
}
