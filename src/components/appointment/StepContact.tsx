import type { ReactNode } from 'react'
import { LIMITS, type AppointmentData, type Errors, type FieldKey } from './form'
import FieldError from './FieldError'

interface Props {
  data: AppointmentData
  errors: Errors
  onChange: (key: FieldKey, value: string) => void
}

function Label({ htmlFor, children, required }: { htmlFor: string; children: ReactNode; required?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="flex items-baseline gap-2 text-lg font-medium">
      {children}
      <span className={`text-[0.9375rem] font-normal ${required ? 'text-vermilion' : 'text-ink-muted'}`}>{required ? '必填' : '選填'}</span>
    </label>
  )
}

export default function StepContact({ data, errors, onChange }: Props) {
  const describe = (key: FieldKey, extra?: string) => [errors[key] ? `err-${key}` : '', extra ?? ''].filter(Boolean).join(' ') || undefined

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-serif text-[1.625rem] tracking-[0.1em]">聯絡資料</h2>
        <p className="mt-2 text-ink-soft">這是操作展示，填寫的資料只暫存在這個畫面，不會送出或儲存，離開頁面後即清除。</p>
      </div>

      <div>
        <Label htmlFor="field-name" required>
          姓名
        </Label>
        <input
          id="field-name"
          type="text"
          autoComplete="name"
          value={data.name}
          onChange={(e) => onChange('name', e.target.value)}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={describe('name')}
          className="field mt-2"
        />
        <FieldError id="err-name" message={errors.name} />
      </div>

      <div>
        <Label htmlFor="field-phone" required>
          聯絡電話
        </Label>
        <input
          id="field-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="例如 0912-345-678"
          value={data.phone}
          onChange={(e) => onChange('phone', e.target.value)}
          aria-invalid={errors.phone ? true : undefined}
          aria-describedby={describe('phone')}
          className="field mt-2"
        />
        <FieldError id="err-phone" message={errors.phone} />
      </div>

      <div>
        <Label htmlFor="field-lineId">LINE ID</Label>
        <input
          id="field-lineId"
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          value={data.lineId}
          onChange={(e) => onChange('lineId', e.target.value)}
          aria-invalid={errors.lineId ? true : undefined}
          aria-describedby={describe('lineId')}
          className="field mt-2"
        />
        <FieldError id="err-lineId" message={errors.lineId} />
      </div>

      <div>
        <Label htmlFor="field-note">備註</Label>
        <textarea
          id="field-note"
          rows={4}
          value={data.note}
          onChange={(e) => onChange('note', e.target.value)}
          aria-invalid={errors.note ? true : undefined}
          aria-describedby={describe('note', 'note-count')}
          className="field mt-2 resize-y"
        />
        <div className="flex justify-between gap-4">
          <FieldError id="err-note" message={errors.note} />
          <p id="note-count" className={`mt-2 ml-auto text-[0.9375rem] tabular-nums ${data.note.length > LIMITS.note ? 'text-vermilion' : 'text-ink-muted'}`}>
            {data.note.length}／{LIMITS.note}
          </p>
        </div>
      </div>
    </div>
  )
}
