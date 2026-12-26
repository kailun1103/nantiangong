import { Check } from 'lucide-react'
import { markSize } from '../../lib/markSize'
import type { BookableService } from './api'
import ContactFallback from './ContactFallback'
import FieldError from './FieldError'

interface Props {
  services: BookableService[]
  value: string
  preselected: boolean
  error?: string
  onChange: (serviceId: string) => void
}

export default function StepService({ services, value, preselected, error, onChange }: Props) {
  if (services.length === 0) {
    return (
      <div className="space-y-6">
        <h2 tabIndex={-1} className="font-serif text-[1.625rem] tracking-[0.1em] outline-none">
          選擇服務項目
        </h2>
        <ContactFallback title="目前沒有開放線上預約的服務">
          <p>服務日期由宮方安排，請透過 LINE 或電話詢問可辦理的服務與時間。</p>
        </ContactFallback>
      </div>
    )
  }

  return (
    <fieldset id="field-service" className="min-w-0" aria-describedby={error ? 'err-service' : undefined}>
      {/* 標題放在 legend 裡：選項群組的名稱與其他步驟一致的 h2 標題（換到這一步時焦點移到標題） */}
      <legend>
        <h2 tabIndex={-1} className="font-serif text-[1.625rem] tracking-[0.1em] outline-none">
          選擇服務項目
        </h2>
      </legend>
      {preselected && <p className="mt-2 text-ink-soft">已依您剛才瀏覽的服務預先選好，可以直接下一步或改選。</p>}
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {services.map((s) => (
          <label
            key={s.serviceId}
            className="relative flex min-h-16 cursor-pointer items-center gap-4 rounded-[2px] border border-line-strong bg-white px-4 py-3 transition-colors hover:border-ink-muted has-checked:border-vermilion has-checked:bg-[#fbf3f1] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-vermilion"
          >
            <input
              type="radio"
              name="service"
              value={s.serviceId}
              checked={value === s.serviceId}
              onChange={() => onChange(s.serviceId)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={`grid size-10 shrink-0 place-items-center bg-paper-2 font-serif transition-colors peer-checked:bg-vermilion peer-checked:text-paper ${markSize(s.mark, 'text-xl', 'text-[0.9375rem]')}`}
            >
              {s.mark || s.name.slice(0, 1)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium tracking-[0.06em]">{s.name}</span>
              {s.specialDateOnly && <span className="block text-[0.9375rem] text-vermilion">僅於宮方排定的特定日期辦理</span>}
            </span>
            {/* 勾號：選取狀態不只靠顏色辨識 */}
            <Check size={20} strokeWidth={2.25} aria-hidden="true" className="hidden shrink-0 text-vermilion peer-checked:block" />
          </label>
        ))}
      </div>
      <FieldError id="err-service" message={error} />
    </fieldset>
  )
}
