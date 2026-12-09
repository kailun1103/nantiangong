import FormField from '../../ui/FormField'
import { fieldError } from '../model/issues'
import { CONTENT_LIMITS } from '../model/limits'
import { charCount, isAllowedActionHref } from '../model/validation'

export interface ActionLinkValue {
  label: string
  href: string
}

interface Props {
  legend: string
  /** 欄位路徑（錯誤用），例如 primaryCta */
  path: string
  value: ActionLinkValue | null
  onChange: (next: ActionLinkValue | null) => void
  errors: Record<string, string>
  /** 可清空（null）；必填時不顯示「不使用」 */
  optional?: boolean
  description?: string
  readOnly?: boolean
}

/** 行動按鈕／報名連結：按鈕文字＋站內路徑、tel: 或 https 網址 */
export default function ActionLinkField({ legend, path, value, onChange, errors, optional = true, description, readOnly = false }: Props) {
  const current = value ?? { label: '', href: '' }
  const hrefHint = current.href && !isAllowedActionHref(current.href) ? '連結只接受站內路徑（/ 開頭）、電話（tel:+886…）或 https:// 網址' : undefined

  return (
    <fieldset className="flex min-w-0 flex-col gap-4">
      <legend className="flex items-baseline gap-2 font-medium">
        {legend}
        <span className={`text-sm font-normal ${optional ? 'text-ink-muted' : 'text-vermilion'}`}>{optional ? '選填' : '必填'}</span>
      </legend>
      {description && <p className="-mt-2 text-[0.9375rem] text-ink-muted">{description}</p>}
      {optional && value === null ? (
        <button type="button" disabled={readOnly} onClick={() => onChange({ label: '', href: '' })} className="btn btn-outline btn-sm w-fit">
          加入{legend}
        </button>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
          <FormField
            label="按鈕文字"
            required
            error={fieldError(errors, `${path}.label`)}
            count={{ value: charCount(current.label), max: CONTENT_LIMITS.actionLabel }}
          >
            {(control) => (
              <input
                {...control}
                type="text"
                readOnly={readOnly}
                value={current.label}
                onChange={(e) => onChange({ ...current, label: e.target.value })}
                className="field"
              />
            )}
          </FormField>
          <FormField
            label="連結"
            required
            error={fieldError(errors, `${path}.href`) ?? hrefHint}
            description="例如 /appointment、tel:+886965393245、https://lin.ee/…"
          >
            {(control) => (
              <input
                {...control}
                type="text"
                inputMode="url"
                spellCheck={false}
                readOnly={readOnly}
                value={current.href}
                onChange={(e) => onChange({ ...current, href: e.target.value.trim() })}
                className="field"
              />
            )}
          </FormField>
        </div>
      )}
      {optional && value !== null && !readOnly && (
        <button type="button" onClick={() => onChange(null)} className="text-link w-fit text-[0.9375rem]">
          不使用{legend}
        </button>
      )}
    </fieldset>
  )
}
