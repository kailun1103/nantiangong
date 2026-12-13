import type { ReactNode } from 'react'
import { LIMITS, textLength, type AppointmentDraft, type ContactKey, type Errors } from './form'
import FieldError from './FieldError'

interface Props {
  data: AppointmentDraft
  errors: Errors
  onChange: (key: ContactKey, value: string) => void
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
  const describe = (key: ContactKey, ...extra: string[]) =>
    [errors[key] ? `err-${key}` : '', ...extra].filter(Boolean).join(' ') || undefined
  const noteLength = textLength(data.note.trim())

  return (
    <div className="space-y-8">
      <div>
        <h2 tabIndex={-1} className="font-serif text-[1.625rem] tracking-[0.1em] outline-none">
          聯絡資料
        </h2>
        <p className="mt-2 text-ink-soft">
          一筆預約為一位接受服務的人。請填寫接受服務者的姓名與可聯繫的電話，宮方會以電話或 LINE 與您確認。
        </p>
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
          aria-required="true"
          aria-describedby={describe('name')}
          className="field mt-2"
        />
        <FieldError id="err-name" message={errors.name} />
      </div>

      <div>
        <Label htmlFor="field-phone" required>
          聯絡電話
        </Label>
        <p id="hint-phone" className="mt-1 text-[0.9375rem] text-ink-muted">
          手機或市話，例如 0912-345-678 或 02-2345-6789；家人可共用同一支電話。
        </p>
        <input
          id="field-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={data.phone}
          onChange={(e) => onChange('phone', e.target.value)}
          aria-invalid={errors.phone ? true : undefined}
          aria-required="true"
          aria-describedby={describe('phone', 'hint-phone')}
          className="field mt-2"
        />
        <FieldError id="err-phone" message={errors.phone} />
      </div>

      <div>
        <Label htmlFor="field-lineId">LINE ID</Label>
        <p id="hint-lineId" className="mt-1 text-[0.9375rem] text-ink-muted">
          供宮方人工聯繫參考，不會自動傳送訊息。
        </p>
        <input
          id="field-lineId"
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={data.lineId}
          onChange={(e) => onChange('lineId', e.target.value)}
          aria-invalid={errors.lineId ? true : undefined}
          aria-describedby={describe('lineId', 'hint-lineId')}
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
          <p id="note-count" className={`mt-2 ml-auto text-[0.9375rem] tabular-nums ${noteLength > LIMITS.note ? 'text-vermilion' : 'text-ink-muted'}`}>
            {noteLength}／{LIMITS.note}
          </p>
        </div>
      </div>
    </div>
  )
}
