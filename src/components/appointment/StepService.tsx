import { Check } from 'lucide-react'
import { services } from '../../data/services'
import FieldError from './FieldError'

interface Props {
  value: string
  preselected: boolean
  error?: string
  onChange: (slug: string) => void
}

export default function StepService({ value, preselected, error, onChange }: Props) {
  return (
    <fieldset id="field-service" className="min-w-0" aria-describedby={error ? 'err-service' : undefined}>
      <legend className="font-serif text-[1.625rem] font-semibold tracking-[0.1em]">選擇服務項目</legend>
      {preselected && <p className="mt-2 text-ink-soft">已依您剛才瀏覽的服務預先選好，可以直接下一步或改選。</p>}
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {services.map((s) => (
          <label
            key={s.slug}
            className="relative flex min-h-16 cursor-pointer items-center gap-4 rounded-[2px] border border-line-strong bg-white px-4 py-3 transition-colors hover:border-ink-muted has-checked:border-vermilion has-checked:bg-[#fbf3f1] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-vermilion"
          >
            <input
              type="radio"
              name="service"
              value={s.slug}
              checked={value === s.slug}
              onChange={() => onChange(s.slug)}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className="grid size-10 shrink-0 place-items-center bg-paper-2 font-serif text-xl transition-colors peer-checked:bg-vermilion peer-checked:text-paper"
            >
              {s.mark}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium tracking-[0.06em]">{s.name}</span>
              {s.specialDateOnly && <span className="block text-[0.9375rem] text-vermilion">僅於特定日期辦理</span>}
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
