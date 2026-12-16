import { useId, useState } from 'react'

/*
 * ServiceChecks：服務勾選（一般勾選框）。特殊日服務（specialDateOnly）收在「特殊日服務」<details> 裡，
 * 有勾選其中任何一項時自動展開，摘要顯示「（已選 N）」。
 *
 * Props（ServiceChecksProps）
 * - services: ServiceOption[]（AdminBookingService 可直接傳入）
 * - value: 已勾選的服務 id；onChange(ids)
 * - legend?: 預設「服務」
 * - error?: 錯誤訊息；有值時每個勾選框 aria-invalid，並以 aria-describedby 讀出（focusFirstError 會聚焦第一個勾選框）
 * - disabled?: 全部停用
 */

export interface ServiceOption {
  id: string
  name: string
  /** 只在特殊日開放的服務：收進「特殊日服務」 */
  specialDateOnly?: boolean
  /** false：服務目前不接受線上預約（仍可勾選，標示「未開放」） */
  bookingEnabled?: boolean
}

export interface ServiceChecksProps {
  services: ServiceOption[]
  value: string[]
  onChange: (ids: string[]) => void
  legend?: string
  error?: string
  disabled?: boolean
}

export function ServiceChecks({ services, value, onChange, legend = '服務', error, disabled }: ServiceChecksProps) {
  const id = useId()
  const errorId = `${id}-error`
  const regular = services.filter((s) => !s.specialDateOnly)
  const special = services.filter((s) => s.specialDateOnly)
  const specialSelected = special.filter((s) => value.includes(s.id)).length
  const [specialOpen, setSpecialOpen] = useState(false)

  function toggle(serviceId: string, checked: boolean) {
    onChange(checked ? [...value.filter((v) => v !== serviceId), serviceId] : value.filter((v) => v !== serviceId))
  }

  const item = (s: ServiceOption) => (
    <label key={s.id} className="inline-flex min-h-9 cursor-pointer items-center gap-2 has-disabled:cursor-not-allowed">
      <input
        type="checkbox"
        checked={value.includes(s.id)}
        disabled={disabled}
        onChange={(e) => toggle(s.id, e.target.checked)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="size-[1.125rem] accent-vermilion"
      />
      <span>
        {s.name}
        {s.bookingEnabled === false && <span className="ml-1 text-sm text-ink-muted">未開放</span>}
      </span>
    </label>
  )

  return (
    <fieldset className="min-w-0" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1 font-medium">{legend}</legend>
      {regular.length > 0 && <div className="flex flex-wrap gap-x-5 gap-y-0.5">{regular.map(item)}</div>}
      {special.length > 0 && (
        <details
          open={specialOpen || specialSelected > 0}
          onToggle={(e) => setSpecialOpen(e.currentTarget.open)}
          className="mt-1.5"
        >
          <summary className="cursor-pointer py-0.5 text-[0.9375rem] text-ink-soft">
            特殊日服務{specialSelected > 0 ? `（已選 ${specialSelected}）` : ''}
          </summary>
          <div className="flex flex-wrap gap-x-5 gap-y-0.5 pt-1">{special.map(item)}</div>
        </details>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-[0.9375rem] text-vermilion">
          {error}
        </p>
      )}
    </fieldset>
  )
}
