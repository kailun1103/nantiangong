import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Check, ExternalLink, Minus } from 'lucide-react'
import { adminMeta } from '../../../lib/seo'
import { useBookingService, useRefreshBookingService, useUpdateBookingService } from '../../../hooks/admin/booking/useBookingServices'
import type { AdminBookingService } from '../../../hooks/admin/booking/types'
import AdminPageHeader from '../../../components/admin/ui/AdminPageHeader'
import ConfirmDialog from '../../../components/admin/ui/ConfirmDialog'
import QueryState from '../../../components/admin/ui/QueryState'
import SaveStatus from '../../../components/admin/ui/SaveStatus'
import StatusBadge from '../../../components/admin/ui/StatusBadge'
import { formatAdminDateTime } from '../../../components/admin/ui/format'
import { useToast } from '../../../components/admin/ui/useToast'
import { useUnsavedChangesPrompt } from '../../../components/admin/ui/useUnsavedChangesPrompt'
import { STALE_MESSAGE, bookingErrorMessage, isStaleError } from '../../../components/admin/booking/bookingErrors'
import { PUBLIC_STATUS_LABELS, PUBLIC_STATUS_TONES } from '../../../components/admin/booking/labels'

export function meta() {
  return adminMeta('服務預約設定詳細')
}

function Requirement({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? (
        <Check size={18} aria-hidden="true" className="mt-1 shrink-0 text-[#3d6b47]" />
      ) : (
        <Minus size={18} aria-hidden="true" className="mt-1 shrink-0 text-vermilion" />
      )}
      <span>
        <span className="sr-only">{ok ? '已符合：' : '未符合：'}</span>
        {children}
      </span>
    </li>
  )
}

function PolicyForm({ service }: { service: AdminBookingService }) {
  const toast = useToast()
  const update = useUpdateBookingService(service.id)
  const refresh = useRefreshBookingService(service.id)
  const [bookingEnabled, setBookingEnabled] = useState(service.bookingEnabled)
  const [specialDateOnly, setSpecialDateOnly] = useState(service.specialDateOnly)
  const [allowMultiSlot, setAllowMultiSlot] = useState(service.allowMultiSlot)
  const [confirmDisable, setConfirmDisable] = useState(false)
  const [stale, setStale] = useState(false)
  const dirty = bookingEnabled !== service.bookingEnabled || specialDateOnly !== service.specialDateOnly || allowMultiSlot !== service.allowMultiSlot
  const { dialog } = useUnsavedChangesPrompt(dirty)

  function save() {
    const multiSlotChanged = allowMultiSlot !== service.allowMultiSlot
    update.mutate(
      { expectedVersion: service.version, bookingEnabled, specialDateOnly, allowMultiSlot },
      {
        onSuccess: (saved) => {
          setConfirmDisable(false)
          setStale(false)
          setBookingEnabled(saved.bookingEnabled)
          setSpecialDateOnly(saved.specialDateOnly)
          setAllowMultiSlot(saved.allowMultiSlot)
          const details = [saved.bookingEnabled ? '預約開關：開啟' : '預約開關：關閉，已停止新的申請']
          if (multiSlotChanged) details.push(saved.allowMultiSlot ? '可連續預約多個時段：開啟' : '可連續預約多個時段：關閉，已約好的預約不受影響')
          toast.success('已儲存預約設定', details.join('；'))
        },
        onError: (error) => {
          setConfirmDisable(false)
          if (isStaleError(error)) {
            setStale(true)
            void refresh()
          }
        },
      },
    )
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (update.isPending || !dirty) return
    // 關閉預約且有未來有效預約時，先說明影響
    if (service.bookingEnabled && !bookingEnabled && service.futureActiveAppointmentCount > 0) {
      setConfirmDisable(true)
      return
    }
    save()
  }

  const state = update.isPending ? 'saving' : update.isError && !stale ? 'failed' : dirty ? 'unsaved' : 'saved'

  return (
    <form onSubmit={submit} className="border border-line p-4 md:p-6">
      <h2 className="font-sans text-lg font-medium tracking-[0.04em]">預約政策</h2>
      <p className="mt-1 text-ink-soft">與服務介紹的發布分開；儲存後立即生效，並記錄在操作紀錄。</p>

      {stale && (
        <div role="alert" className="mt-3 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          <p>{STALE_MESSAGE}</p>
          <p className="mt-1">
            目前伺服器上的設定：預約{service.bookingEnabled ? '開啟' : '關閉'}、{service.specialDateOnly ? '僅特定日期' : '無特殊日限制'}、
            {service.allowMultiSlot ? '可連續預約多個時段' : '一次只能約一個時段'}。
          </p>
          <button
            type="button"
            onClick={() => {
              setBookingEnabled(service.bookingEnabled)
              setSpecialDateOnly(service.specialDateOnly)
              setAllowMultiSlot(service.allowMultiSlot)
              setStale(false)
              update.reset()
            }}
            className="btn btn-outline btn-sm mt-2"
          >
            改用最新設定
          </button>
        </div>
      )}

      <div className="mt-5 flex flex-col gap-5">
        <div>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
            <input type="checkbox" checked={bookingEnabled} onChange={(e) => setBookingEnabled(e.target.checked)} className="size-5 accent-vermilion" aria-describedby="policy-booking-desc" />
            開放線上預約
          </label>
          <p id="policy-booking-desc" className="ml-8 text-[0.9375rem] text-ink-muted">
            關閉後官網停止接受此服務的新申請；已有的預約保留，不會自動取消。
          </p>
        </div>
        <div>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
            <input
              type="checkbox"
              checked={specialDateOnly}
              onChange={(e) => setSpecialDateOnly(e.target.checked)}
              className="size-5 accent-vermilion"
              aria-describedby="policy-special-desc"
            />
            僅於特定日期辦理（特殊日服務）
          </label>
          <p id="policy-special-desc" className="ml-8 text-[0.9375rem] text-ink-muted">
            例如天赦日、鳳凰日。官網會標示「僅於特定日期辦理」；日期由宮方在時段中加入此服務來安排，系統不會自動推算曆法。
          </p>
        </div>
        <div>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
            <input
              type="checkbox"
              checked={allowMultiSlot}
              onChange={(e) => setAllowMultiSlot(e.target.checked)}
              className="size-5 accent-vermilion"
              aria-describedby="policy-multi-desc"
            />
            可連續預約多個時段
          </label>
          <p id="policy-multi-desc" className="ml-8 text-[0.9375rem] text-ink-muted">
            開啟後，民眾可以從一個時段開始，連續預約好幾個時段（例如每個時段一小時，就能一次約兩、三個小時），每個時段各占一個名額。關閉只影響之後的新申請，已經約好的不受影響。
          </p>
        </div>
      </div>

      {update.isError && !stale && (
        <p role="alert" className="mt-4 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          {bookingErrorMessage(update.error)}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <SaveStatus state={state} savedAt={state === 'saved' ? service.updatedAt : undefined} />
        <button type="submit" disabled={update.isPending || !dirty} aria-busy={update.isPending} className="btn btn-primary btn-sm">
          儲存預約設定
        </button>
      </div>

      <ConfirmDialog
        open={confirmDisable}
        title="關閉這項服務的線上預約？"
        description={`關閉後官網停止接受「${service.name}」的新申請。目前有 ${service.futureActiveAppointmentCount} 筆未來的有效預約會保留，請宮方人工處理。`}
        confirmLabel="關閉預約並儲存"
        tone="danger"
        pending={update.isPending}
        error={update.isError && !stale ? bookingErrorMessage(update.error) : undefined}
        onConfirm={save}
        onCancel={() => setConfirmDisable(false)}
      />
      {dialog}
    </form>
  )
}

function ServiceView({ service }: { service: AdminBookingService }) {
  const published = service.publicStatus === 'PUBLISHED'
  const hasSlots = service.futureOpenSlotCount > 0
  // bookable：內容已發布且預約開啟（由 API 判定）；另需有開放中的未來時段
  const open = service.bookable && hasSlots

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <PolicyForm service={service} />

      <aside className="flex flex-col gap-4">
        <section aria-labelledby="readiness-title" className="border border-line bg-paper-2/50 p-4 md:p-5">
          <h2 id="readiness-title" className="font-sans text-lg font-medium tracking-[0.04em]">
            {open ? '民眾目前可以線上申請' : '民眾目前無法線上申請'}
          </h2>
          <ul className="mt-3 flex flex-col gap-2">
            <Requirement ok={published}>服務介紹已發布（目前：{PUBLIC_STATUS_LABELS[service.publicStatus]}）</Requirement>
            <Requirement ok={service.bookingEnabled}>預約開關已開啟</Requirement>
            <Requirement ok={hasSlots}>
              有接受此服務、尚未開始的開放時段（{service.futureOpenSlotCount} 個；全部未來時段 {service.futureSlotCount} 個）
            </Requirement>
          </ul>
          <p className="mt-3 text-[0.9375rem] text-ink-muted">未來有效預約：{service.futureActiveAppointmentCount} 筆</p>
          <div className="mt-4 flex flex-col gap-2">
            <Link to={`/admin/slots?view=list&serviceId=${service.id}`} className="btn btn-outline btn-sm">
              查看此服務的時段
            </Link>
            <Link to={`/admin/appointments?serviceId=${service.id}`} className="btn btn-outline btn-sm">
              查看此服務的預約
            </Link>
          </div>
        </section>

        <section aria-labelledby="content-title" className="border border-line p-4 md:p-5">
          <h2 id="content-title" className="font-sans text-lg font-medium tracking-[0.04em]">
            服務介紹
          </h2>
          <p className="mt-1 text-[0.9375rem] text-ink-soft">名稱、說明、費用文字與照片屬於內容，需另外編輯、送審與發布，和預約開關是不同的操作。</p>
          <Link to={`/admin/content/services/${service.contentEntryId}`} className="btn btn-outline btn-sm mt-3">
            <ExternalLink size={16} aria-hidden="true" />
            修改服務介紹
          </Link>
        </section>
      </aside>
    </div>
  )
}

export default function BookingServiceDetailPage() {
  const { id = '' } = useParams()
  const query = useBookingService(id)
  const service = query.data

  return (
    <>
      <AdminPageHeader
        title={service ? service.name : '服務預約設定'}
        back={{ to: '/admin/booking-services', label: '回到服務預約設定' }}
        status={service && <StatusBadge tone={PUBLIC_STATUS_TONES[service.publicStatus]}>{PUBLIC_STATUS_LABELS[service.publicStatus]}</StatusBadge>}
        meta={service && `代碼 ${service.code}・最後更新 ${formatAdminDateTime(service.updatedAt)}${service.updatedBy ? `（${service.updatedBy.displayName}）` : ''}`}
      />
      <QueryState query={query} loadingLabel="正在載入服務設定…" notFound={{ title: '找不到這項服務', backTo: '/admin/booking-services', backLabel: '回到服務預約設定' }}>
        {(data) => <ServiceView service={data} />}
      </QueryState>
    </>
  )
}
