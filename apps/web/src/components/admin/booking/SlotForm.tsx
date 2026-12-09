import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Lock } from 'lucide-react'
import type { AdminBookingService, AdminSlotDetail } from '../../../hooks/admin/booking/types'
import FormField from '../ui/FormField'
import { focusFirstError, focusFirstErrorSoon } from '../ui/focusFirstError'
import { APPOINTMENT_STATUS_LABELS } from './labels'
import {
  SLOT_CAPACITY_MAX,
  SLOT_NOTE_MAX,
  affectedByRemoval,
  validateSlotForm,
  type SlotFormErrors,
  type SlotFormField,
  type SlotFormValues,
} from './slotFormModel'

/** 有錯誤訊息的欄位（開放狀態是勾選框，不會出錯） */
function isFormField(key: keyof SlotFormValues): key is SlotFormField {
  return key !== 'isOpen'
}

interface Props {
  initial: SlotFormValues
  services: AdminBookingService[]
  /** 編輯時的原時段：鎖定起訖、容量下限、移除服務的影響 */
  slot?: AdminSlotDetail
  pending: boolean
  /** 伺服器回傳的欄位錯誤 */
  serverErrors?: SlotFormErrors
  /** 伺服器回傳的整體錯誤 */
  serverMessage?: string
  submitLabel: string
  onSubmit: (values: SlotFormValues) => void
  onDirtyChange?: (dirty: boolean) => void
  /** 表單下方的額外操作（例如取消連結） */
  secondary?: ReactNode
}

/**
 * 時段表單：日期、開始／結束、接受服務（多選）、共同名額、開放狀態與內部說明。
 * 所有服務共用同一組接待資源與名額；已有預約紀錄的時段不能改起訖時間（請改用預約改期）。
 */
export default function SlotForm({
  initial,
  services,
  slot,
  pending,
  serverErrors,
  serverMessage,
  submitLabel,
  onSubmit,
  onDirtyChange,
  secondary,
}: Props) {
  const id = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<SlotFormErrors>({})
  const lockTimes = Boolean(slot?.timeLocked)
  const minCapacity = slot ? Math.max(1, slot.activeCount) : undefined
  const affected = affectedByRemoval(slot, values.serviceIds)
  const shown: SlotFormErrors = { ...serverErrors, ...errors }

  // API 回欄位錯誤（例如時段重疊）時，焦點移到第一個錯誤欄位，讀屏與鍵盤使用者才知道要改哪裡
  useEffect(() => {
    if (serverErrors && Object.values(serverErrors).some(Boolean)) focusFirstErrorSoon(() => formRef.current)
  }, [serverErrors])

  function update<K extends keyof SlotFormValues>(key: K, value: SlotFormValues[K]) {
    const next = { ...values, [key]: value }
    setValues(next)
    onDirtyChange?.(JSON.stringify(next) !== JSON.stringify(initial))
    const field: keyof SlotFormValues = key
    if (isFormField(field) && errors[field]) setErrors((e) => ({ ...e, [field]: undefined }))
  }

  function toggleService(serviceId: string, checked: boolean) {
    update('serviceIds', checked ? [...values.serviceIds, serviceId] : values.serviceIds.filter((s) => s !== serviceId))
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    const next = validateSlotForm(values, { minCapacity, slot })
    setErrors(next)
    if (Object.values(next).some(Boolean)) {
      requestAnimationFrame(() => focusFirstError(formRef.current))
      return
    }
    onSubmit(values)
  }

  const timeDescription = lockTimes ? (
    <span className="inline-flex items-start gap-1">
      <Lock size={14} aria-hidden="true" className="mt-1 shrink-0" />
      已有預約紀錄，日期與起訖時間不能修改；需要移動預約請在預約詳細頁改期。
    </span>
  ) : undefined

  const knownServiceIds = new Set(services.map((s) => s.id))
  const orphanServices = (slot?.services ?? []).filter((s) => !knownServiceIds.has(s.id))

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex max-w-3xl flex-col gap-6">
      <div className="grid gap-5 sm:grid-cols-3">
        <FormField label="日期" required error={shown.date} description={timeDescription} className="sm:col-span-3 md:col-span-1">
          {(control) => (
            <input
              {...control}
              type="date"
              value={values.date}
              disabled={lockTimes}
              onChange={(e) => update('date', e.target.value)}
              className="field disabled:bg-paper-2"
            />
          )}
        </FormField>
        <FormField label="開始時間" required error={shown.start}>
          {(control) => (
            <input
              {...control}
              type="time"
              step={300}
              value={values.start}
              disabled={lockTimes}
              onChange={(e) => update('start', e.target.value)}
              className="field disabled:bg-paper-2"
            />
          )}
        </FormField>
        <FormField label="結束時間" required error={shown.end} description="前後時段可以相接，不能重疊。">
          {(control) => (
            <input
              {...control}
              type="time"
              step={300}
              value={values.end}
              disabled={lockTimes}
              onChange={(e) => update('end', e.target.value)}
              className="field disabled:bg-paper-2"
            />
          )}
        </FormField>
      </div>

      <fieldset aria-describedby={`${id}-services-desc${shown.serviceIds ? ` ${id}-services-error` : ''}`}>
        <legend className="flex items-baseline gap-2 font-medium">
          接受的服務<span className="text-sm font-normal text-vermilion">必填</span>
        </legend>
        <p id={`${id}-services-desc`} className="mt-1 text-[0.9375rem] text-ink-muted">
          勾選此時段可以接受的服務；所有勾選的服務共用下方的名額。特殊日服務只會出現在有勾選它的時段。
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {services.map((service) => (
            <label key={service.id} className="flex min-h-11 cursor-pointer items-center gap-3 border border-line-strong bg-white px-3 py-2 has-checked:border-vermilion">
              <input
                type="checkbox"
                checked={values.serviceIds.includes(service.id)}
                onChange={(e) => toggleService(service.id, e.target.checked)}
                aria-invalid={shown.serviceIds ? true : undefined}
                className="size-5 accent-vermilion"
              />
              <span className="min-w-0">
                <span className="block">{service.name}</span>
                <span className="block text-sm text-ink-muted">
                  {service.bookingEnabled ? '開放線上預約' : '未開放線上預約'}
                  {service.specialDateOnly ? '・特殊日服務' : ''}
                </span>
              </span>
            </label>
          ))}
          {orphanServices.map((service) => (
            <p key={service.id} className="border border-line px-3 py-2 text-ink-muted">
              {service.name}（服務設定已不在清單中）
            </p>
          ))}
        </div>
        {shown.serviceIds && (
          <p id={`${id}-services-error`} className="mt-1.5 text-[0.9375rem] text-vermilion">
            {shown.serviceIds}
          </p>
        )}
        {affected.length > 0 && (
          <div role="note" className="mt-3 border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3">
            <p className="font-medium">移除服務會影響以下有效預約，請先改期或取消：</p>
            <ul className="mt-2 space-y-1">
              {affected.map((a) => (
                <li key={a.id}>
                  <Link to={`/admin/appointments/${a.id}`} className="text-link">
                    {a.reference} {a.participantName}
                  </Link>
                  <span className="text-ink-soft">
                    （{a.serviceName}，{APPOINTMENT_STATUS_LABELS[a.status]}）
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          label="共同名額"
          required
          error={shown.capacity}
          description={
            slot ? `目前有效預約 ${slot.activeCount} 筆，名額不能低於此數。` : '一筆預約占一個名額，預設 1。'
          }
        >
          {(control) => (
            <input
              {...control}
              type="number"
              inputMode="numeric"
              min={minCapacity ?? 1}
              max={SLOT_CAPACITY_MAX}
              step={1}
              value={values.capacity}
              onChange={(e) => update('capacity', e.target.value)}
              className="field"
            />
          )}
        </FormField>
        <div>
          <p className="font-medium">開放狀態</p>
          <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={values.isOpen}
              onChange={(e) => update('isOpen', e.target.checked)}
              className="size-5 accent-vermilion"
              aria-describedby={`${id}-open-desc`}
            />
            開放民眾申請
          </label>
          <p id={`${id}-open-desc`} className="mt-1 text-[0.9375rem] text-ink-muted">
            關閉後停止新的申請，已有的預約仍保留並可在後台處理。
          </p>
        </div>
      </div>

      <FormField label="內部說明" error={shown.note} count={{ value: values.note.trim().length, max: SLOT_NOTE_MAX }} description="只有後台看得到，例如「道長外出，只接一位」。">
        {(control) => <textarea {...control} rows={3} value={values.note} onChange={(e) => update('note', e.target.value)} className="field resize-y" />}
      </FormField>

      {serverMessage && (
        <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          {serverMessage}
        </p>
      )}

      <div className="flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-end">
        {secondary}
        <button type="submit" disabled={pending} aria-busy={pending} className="btn btn-primary btn-sm">
          {pending ? '儲存中…' : submitLabel}
        </button>
      </div>
    </form>
  )
}
