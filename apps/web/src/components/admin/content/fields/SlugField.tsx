import { Lock } from 'lucide-react'
import FormField from '../../ui/FormField'
import { SLUG_MAX_LENGTH, charCount, slugProblem } from '../model/validation'

interface Props {
  value: string
  onChange: (value: string) => void
  /** 曾經發布過：slug 固定不可修改 */
  locked: boolean
  /** 公開網址的前綴，例如 /events/；沒有詳細頁（代稱只當識別碼）時傳 null */
  pathPrefix: string | null
  /** 說明中的範例代稱 */
  example?: string
  error?: string
  required?: boolean
  readOnly?: boolean
}

/** 網址代稱（slug）：只在初次建立且從未發布前可調整；發布後固定，標題仍可修改 */
export default function SlugField({ value, onChange, locked, pathPrefix, example, error, required = true, readOnly = false }: Props) {
  const hint = slugProblem(value, required)
  return (
    <FormField
      label="網址代稱（slug）"
      required={required}
      error={error ?? (locked ? undefined : value ? hint : undefined)}
      count={locked ? undefined : { value: charCount(value), max: SLUG_MAX_LENGTH }}
      description={
        locked ? (
          <span className="inline-flex items-center gap-1.5">
            <Lock size={14} aria-hidden="true" />
            {pathPrefix === null ? (
              <>已發布過，代稱固定為 {value}；名稱仍可修改。</>
            ) : (
              <>
                已發布過，網址固定為 {pathPrefix}
                {value}，避免既有連結失效；標題仍可修改。
              </>
            )}
          </span>
        ) : pathPrefix === null ? (
          <>
            內部代稱，不會出現在網址，用來辨識這筆資料。小寫英文、數字與連字號{example ? `，例如 ${example}` : ''}。發布後不能再改。
          </>
        ) : (
          <>
            官網網址：{pathPrefix}
            <span className="font-medium text-ink-soft">{value || '（未填）'}</span>。小寫英文、數字與連字號，例如 {example ?? 'zhongyuan-2026'}。發布後不能再改。
          </>
        )
      }
    >
      {(control) => (
        <input
          {...control}
          type="text"
          value={value}
          readOnly={locked || readOnly}
          autoComplete="off"
          spellCheck={false}
          inputMode="url"
          maxLength={SLUG_MAX_LENGTH + 20}
          onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
          className={`field ${locked ? 'bg-paper-2 text-ink-soft' : ''}`}
        />
      )}
    </FormField>
  )
}
