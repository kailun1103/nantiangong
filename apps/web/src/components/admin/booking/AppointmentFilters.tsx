import { useId, useState, type FormEvent } from 'react'
import { Search, X } from 'lucide-react'
import { APPOINTMENT_STATUSES, APPOINTMENT_STATUS_LABELS } from './labels'

export type AppointmentFilterKey = 'from' | 'to' | 'status' | 'serviceId' | 'q' | 'overdue'
export type AppointmentFilterValues = Record<AppointmentFilterKey, string>

interface ServiceOption {
  id: string
  name: string
}

interface Props {
  values: AppointmentFilterValues
  services: ServiceOption[]
  active: boolean
  onChange: (values: Partial<AppointmentFilterValues>) => void
  onClear: () => void
}

const control = 'h-11 w-full min-w-0 rounded-[2px] border border-line-strong bg-white px-3 focus-visible:border-vermilion'

/**
 * 預約列表篩選：日期區間、狀態、服務、姓名／電話／編號、待確認超過 24 小時。
 * 下拉與日期即時套用；文字搜尋按「搜尋」或 Enter 才套用，避免每打一字就查詢。
 */
export default function AppointmentFilters({ values, services, active, onChange, onClear }: Props) {
  const id = useId()
  const [q, setQ] = useState(values.q)
  const [syncedQ, setSyncedQ] = useState(values.q)
  // 網址變動（返回上一頁、清除篩選）時，同步搜尋框內容
  if (syncedQ !== values.q) {
    setSyncedQ(values.q)
    setQ(values.q)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    onChange({ q })
  }

  const rangeInvalid = Boolean(values.from && values.to && values.from > values.to)

  return (
    <form role="search" aria-label="篩選預約" onSubmit={submit} className="mb-6 border border-line bg-paper-2/50 p-4 md:p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0 sm:col-span-2 lg:col-span-2">
          <label htmlFor={`${id}-q`} className="font-medium">
            搜尋
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id={`${id}-q`}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="姓名、電話或預約編號"
              className={control}
            />
            <button type="submit" className="btn btn-outline btn-sm shrink-0">
              <Search size={16} aria-hidden="true" />
              搜尋
            </button>
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-status`} className="font-medium">
            狀態
          </label>
          <select
            id={`${id}-status`}
            value={values.status}
            onChange={(e) => onChange({ status: e.target.value })}
            className={`${control} mt-1.5`}
          >
            <option value="">全部狀態</option>
            {APPOINTMENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {APPOINTMENT_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-service`} className="font-medium">
            服務
          </label>
          <select
            id={`${id}-service`}
            value={values.serviceId}
            onChange={(e) => onChange({ serviceId: e.target.value })}
            className={`${control} mt-1.5`}
          >
            <option value="">全部服務</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="min-w-0 sm:col-span-2">
          <legend className="font-medium">預約日期</legend>
          <div className="mt-1.5 flex items-center gap-2">
            <label htmlFor={`${id}-from`} className="sr-only">
              起日
            </label>
            <input
              id={`${id}-from`}
              type="date"
              value={values.from}
              max={values.to || undefined}
              onChange={(e) => onChange({ from: e.target.value })}
              aria-invalid={rangeInvalid ? true : undefined}
              className={control}
            />
            <span aria-hidden="true">–</span>
            <label htmlFor={`${id}-to`} className="sr-only">
              迄日
            </label>
            <input
              id={`${id}-to`}
              type="date"
              value={values.to}
              min={values.from || undefined}
              onChange={(e) => onChange({ to: e.target.value })}
              aria-invalid={rangeInvalid ? true : undefined}
              className={control}
            />
          </div>
          {rangeInvalid && <p className="mt-1 text-[0.9375rem] text-vermilion">起日不能晚於迄日。</p>}
        </fieldset>
        <div className="flex items-end sm:col-span-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={values.overdue === 'true'}
              onChange={(e) => onChange(e.target.checked ? { overdue: 'true', status: 'PENDING' } : { overdue: '' })}
              className="size-5 accent-vermilion"
            />
            只看待確認超過 24 小時
          </label>
        </div>
      </div>
      {active && (
        <button type="button" onClick={onClear} className="text-link mt-4 inline-flex min-h-10 items-center gap-1">
          <X size={16} aria-hidden="true" />
          清除全部篩選
        </button>
      )}
    </form>
  )
}
