import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { ApiError } from '../../../lib/api/errors'
import { addDays, taipeiToday } from '../../../lib/date'
import { formatDuration } from '../../../lib/duration'
import { textLength } from '../../../lib/textLength'
import { useBookingServices } from '../../../hooks/admin/booking/useBookingServices'
import { useRefreshAppointment, useRescheduleAppointment } from '../../../hooks/admin/booking/useAppointments'
import { useSlotList } from '../../../hooks/admin/booking/useSlots'
import type { AdminSlot, AppointmentDetail } from '../../../hooks/admin/booking/types'
import FormField from '../ui/FormField'
import { focusFirstError } from '../ui/focusFirstError'
import { formatCalendarDay } from '../ui/format'
import { useToast } from '../ui/useToast'
import { STALE_MESSAGE, bookingErrorMessage, isCapacityError, isStaleError } from './bookingErrors'
import { REASON_MAX, formatAppointmentTime, type AppointmentTimeSource } from './labels'
import { buildRescheduleChoices, mapRescheduleFieldErrors, maxSlotCount, resolveSlotCount, type RescheduleChoice } from './rescheduleModel'

interface Props {
  appointment: AppointmentDetail
  onClose: () => void
}

/** 改期可選的範圍：今天起 60 天（後台不受公開窗口限制，後端仍會檢查） */
const RESCHEDULE_RANGE_DAYS = 60

type SlotChoice = RescheduleChoice<AdminSlot>

/** 以現在時間計算可選的時段（規則見 rescheduleModel） */
function toChoices(slots: AdminSlot[], appointment: AppointmentDetail, serviceId: string, allowMultiSlot: boolean): SlotChoice[] {
  return buildRescheduleChoices(slots, appointment, { serviceId, allowMultiSlot, now: Date.now() })
}

/**
 * 改期：重新選服務與時段，顯示原本與新的安排，改期後回到「待確認」。
 * 服務開啟「可連續預約多個時段」時，選好開始的時段後可再選要連續占用幾個時段。
 * 新時段額滿、關閉或不接受該服務時，原預約維持不變，畫面保留在這裡讓使用者重新選擇。
 */
export default function ReschedulePanel({ appointment, onClose }: Props) {
  const id = useId()
  const toast = useToast()
  const formRef = useRef<HTMLFormElement>(null)
  const [serviceId, setServiceId] = useState(appointment.service.id)
  const [slotId, setSlotId] = useState('')
  /** 使用者選的時段數；null 表示用預設值（原本的時段數，不可行時 1） */
  const [chosenCount, setChosenCount] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const [errors, setErrors] = useState<{ slot?: string; reason?: string }>({})
  const today = taipeiToday()
  const services = useBookingServices()
  const slots = useSlotList({ from: today, to: addDays(today, RESCHEDULE_RANGE_DAYS), serviceId })
  const mutation = useRescheduleAppointment(appointment.id)
  const refresh = useRefreshAppointment(appointment.id)

  // 開啟時把焦點移到面板標題，讀屏與手機使用者都能知道內容出現在哪裡
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true })
    titleRef.current?.scrollIntoView({ block: 'nearest' })
  }, [])

  const service = services.data?.find((s) => s.id === serviceId)
  const serviceName = service?.name ?? appointment.service.name
  // 服務資料載入前視為只能約一個時段（與改版前相同）
  const allowMultiSlot = service?.allowMultiSlot ?? false
  const choices = useMemo(
    () => (slots.data ? toChoices(slots.data, appointment, serviceId, allowMultiSlot) : []),
    [slots.data, appointment, serviceId, allowMultiSlot],
  )
  const selected = choices.find((c) => c.slot.id === slotId && !c.disabledReason)
  // 可以選時段數：服務允許連續預約，或維持原服務、原本就占多個時段（可縮短）
  const canChooseCount = maxSlotCount(appointment, { serviceId, allowMultiSlot }) > 1
  const slotCount = selected ? resolveSlotCount(selected, appointment, chosenCount) : 1
  // 新的安排：所選時段起連續 slotCount 個時段
  const target: AppointmentTimeSource | null = selected ? { slot: selected.slot, endSlot: selected.run[slotCount - 1] ?? selected.slot, slotCount } : null
  const fieldErrorsFromServer = mutation.error instanceof ApiError ? mapRescheduleFieldErrors(mutation.error.fieldErrors) : {}
  const submittedCount = mutation.variables?.slotCount ?? 1

  const byDate = useMemo(() => {
    const groups = new Map<string, SlotChoice[]>()
    for (const choice of choices) {
      groups.set(choice.slot.date, [...(groups.get(choice.slot.date) ?? []), choice])
    }
    return [...groups.entries()]
  }, [choices])

  function submit(e: FormEvent) {
    e.preventDefault()
    if (mutation.isPending) return
    const next: typeof errors = {}
    if (!selected || !target) next.slot = '請選擇新的時段'
    if (!reason.trim()) next.reason = '請填寫改期原因'
    else if (textLength(reason.trim()) > REASON_MAX) next.reason = `原因請在 ${REASON_MAX} 字以內`
    setErrors(next)
    if (next.slot || next.reason || !selected || !target) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    mutation.mutate(
      {
        expectedVersion: appointment.version,
        serviceId,
        slotId: selected.slot.id,
        slotCount,
        reason: reason.trim(),
      },
      {
        onSuccess: () => {
          toast.success('已改期', `新的安排為 ${formatAppointmentTime(target)}，狀態為「待確認」，請再與民眾確認。`)
          onClose()
        },
        onError: (error) => {
          if (isStaleError(error)) {
            void refresh()
            toast.error('資料已被更新', STALE_MESSAGE)
            onClose()
            return
          }
          const mapped = error instanceof ApiError ? mapRescheduleFieldErrors(error.fieldErrors) : {}
          if (mapped.slot || mapped.reason) {
            setErrors(mapped)
            requestAnimationFrame(() => focusFirstError(formRef.current))
            return
          }
          if (isCapacityError(error)) {
            // 原預約沒有變更：清除所選時段、重新取得名額與服務設定，讓使用者重選
            setSlotId('')
            setChosenCount(null)
            void slots.refetch()
            void services.refetch()
          }
        },
      },
    )
  }

  const servicesList = services.data ?? []

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-labelledby={`${id}-title`} className="border border-line-strong bg-white p-4 md:p-6">
      <h2 ref={titleRef} tabIndex={-1} id={`${id}-title`} className="text-xl tracking-[0.06em] outline-none">
        改期
      </h2>
      <p className="mt-1 text-ink-soft">改期後狀態為「待確認」，需要再與民眾確認。新時段額滿或不接受此服務時，原本的預約不會變更。</p>

      <div className="mt-5 grid gap-5">
        <FormField label="服務" required description="可同時更換服務；只列出接受此服務的時段。">
          {(control) => (
            <select
              {...control}
              value={serviceId}
              onChange={(e) => {
                setServiceId(e.target.value)
                setSlotId('')
                setChosenCount(null)
                mutation.reset()
              }}
              className="field"
            >
              {servicesList.length === 0 && <option value={appointment.service.id}>{appointment.service.name}</option>}
              {servicesList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.bookable ? '' : '（未開放預約）'}
                </option>
              ))}
            </select>
          )}
        </FormField>

        <fieldset aria-describedby={errors.slot ? `${id}-slot-error` : undefined}>
          <legend className="flex items-baseline gap-2 font-medium">
            {canChooseCount ? '新的開始時段' : '新的時段'}
            <span className="text-sm font-normal text-vermilion">必填</span>
          </legend>
          <p className="mt-1 text-[0.9375rem] text-ink-muted">
            今天起 {RESCHEDULE_RANGE_DAYS} 天內接受「{serviceName}」的時段；剩餘名額已扣除本筆原占用。
          </p>
          {!allowMultiSlot && service && appointment.slotCount > 1 && (
            <p className="mt-1 text-[0.9375rem] text-ink-soft">
              這筆預約原本連續占用 {appointment.slotCount} 個時段；「{serviceName}」目前沒有開放連續預約多個時段，
              {serviceId === appointment.service.id ? '改期後可維持或縮短原本的長度，不能變長。' : '改期後只會占一個時段。'}
            </p>
          )}
          {slots.isError && !slots.data ? (
            <p role="alert" className="mt-3 text-vermilion">
              無法取得時段：{bookingErrorMessage(slots.error)}
              <button type="button" onClick={() => void slots.refetch()} className="text-link ml-2">
                重試
              </button>
            </p>
          ) : !slots.data ? (
            <p role="status" className="mt-3 text-ink-muted">
              正在載入時段…
            </p>
          ) : byDate.length === 0 ? (
            <p className="mt-3 text-ink-soft">沒有接受這項服務的未來時段，請先到「時段設定」新增，或改選其他服務。</p>
          ) : (
            <div className="mt-3 max-h-[22rem] space-y-4 overflow-y-auto pr-1">
              {byDate.map(([date, list]) => (
                <div key={date}>
                  <p className="text-[0.9375rem] font-medium text-ink-soft">{formatCalendarDay(date)}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {list.map((choice) => (
                      <label
                        key={choice.slot.id}
                        className={`flex min-h-12 items-center gap-3 border px-3 py-2 ${
                          choice.disabledReason ? 'cursor-not-allowed border-line bg-paper-2 text-ink-muted' : 'cursor-pointer border-line-strong has-checked:border-vermilion has-checked:bg-[#fbf3f1]'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`${id}-slot`}
                          value={choice.slot.id}
                          checked={slotId === choice.slot.id}
                          disabled={Boolean(choice.disabledReason)}
                          onChange={() => {
                            setSlotId(choice.slot.id)
                            setChosenCount(null)
                            setErrors((e) => ({ ...e, slot: undefined }))
                          }}
                          aria-invalid={errors.slot ? true : undefined}
                          className="size-4 accent-vermilion"
                        />
                        <span className="tabular-nums">
                          {choice.slot.startTime}–{choice.slot.endTime}
                        </span>
                        <span className="ml-auto text-sm">{choice.disabledReason ?? `剩 ${choice.remaining} 位`}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {errors.slot && (
            <p id={`${id}-slot-error`} className="mt-1.5 text-[0.9375rem] text-vermilion">
              {errors.slot}
            </p>
          )}
        </fieldset>

        {canChooseCount && selected && (
          <FormField
            label="連續預約的時段數"
            required
            description={`${
              allowMultiSlot ? `「${serviceName}」可以一次連續預約多個時段。` : `最多 ${appointment.slotCount} 個時段（原本的長度）。`
            }這裡只列出從 ${selected.slot.startTime} 起、同一天時間緊接、接受此服務而且還有名額的時段。`}
          >
            {(control) => (
              <select
                {...control}
                value={slotCount}
                onChange={(e) => {
                  setChosenCount(Number(e.target.value))
                  setErrors((x) => ({ ...x, slot: undefined }))
                }}
                className="field"
              >
                {selected.run.map((last, i) => {
                  const count = i + 1
                  const isCurrent = count === selected.currentCount
                  return (
                    <option key={last.id} value={count} disabled={isCurrent}>
                      {count} 個時段（{selected.slot.startTime}–{last.endTime}，{formatDuration(selected.slot.startsAt, last.endsAt)}）{isCurrent ? '・目前的安排' : ''}
                    </option>
                  )
                })}
              </select>
            )}
          </FormField>
        )}

        <div className="grid gap-3 border-y border-line py-4 md:grid-cols-[1fr_auto_1fr] md:items-center" aria-live="polite">
          <div>
            <p className="text-sm text-ink-muted">原本</p>
            <p className="font-medium">{appointment.service.name}</p>
            <p className="tabular-nums">{formatAppointmentTime(appointment)}</p>
            {appointment.slotCount > 1 && <p className="text-sm text-ink-muted">連續 {appointment.slotCount} 個時段</p>}
          </div>
          <ArrowRight size={20} aria-hidden="true" className="hidden text-ink-muted md:block" />
          <div>
            <p className="text-sm text-ink-muted">新的安排（改期後待確認）</p>
            <p className="font-medium">{serviceName}</p>
            <p className="tabular-nums">{target ? formatAppointmentTime(target) : '尚未選擇時段'}</p>
            {target && slotCount > 1 && <p className="text-sm text-ink-muted">連續 {slotCount} 個時段</p>}
          </div>
        </div>

        <FormField label="改期原因" required error={errors.reason} count={{ value: textLength(reason.trim()), max: REASON_MAX }} description="會寫入操作紀錄。">
          {(control) => (
            <textarea
              {...control}
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                if (errors.reason) setErrors((x) => ({ ...x, reason: undefined }))
              }}
              className="field resize-y"
            />
          )}
        </FormField>
      </div>

      {mutation.isError && !isStaleError(mutation.error) && !fieldErrorsFromServer.slot && !fieldErrorsFromServer.reason && (
        <p role="alert" className="mt-4 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          {bookingErrorMessage(mutation.error)}
          {submittedCount > 1 && isCapacityError(mutation.error) && ' 連續預約多個時段時，其中任何一個時段額滿、關閉或不接受此服務，都無法改期。'}
        </p>
      )}

      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} disabled={mutation.isPending} className="btn btn-outline btn-sm">
          取消改期
        </button>
        <button type="submit" disabled={mutation.isPending} aria-busy={mutation.isPending} className="btn btn-primary btn-sm">
          {mutation.isPending ? '處理中…' : '確認改期'}
        </button>
      </div>
    </form>
  )
}
