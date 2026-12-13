import { useId, type ReactNode } from 'react'

/** 傳給輸入元件的屬性：id、說明與錯誤的關聯、必填與錯誤狀態 */
export interface FieldControlProps {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
  'aria-required'?: true
}

interface Props {
  label: string
  /** 指定欄位 id；未提供時自動產生 */
  id?: string
  required?: boolean
  /** 欄位附近的格式或用途說明 */
  description?: ReactNode
  /** 錯誤訊息；有值時欄位標示為錯誤並由 aria-describedby 讀出 */
  error?: string
  /** 字數提示：目前字數／上限，超過時以朱紅標示 */
  count?: { value: number; max: number }
  /** 以 render prop 取得 control 屬性，套用到 input／textarea／select */
  children: (control: FieldControlProps) => ReactNode
  className?: string
}

/**
 * 表單欄位：標籤、必填／選填、說明、字數與錯誤訊息。
 * 用法：
 *   <FormField label="標題" required error={errors.title} count={{ value: textLength(title), max: 60 }}>
 *   （字數用 lib/textLength 的 textLength，與後端相同；不要用 .length，emoji 會被算成 2 字）
 *     {(control) => <input {...control} className="field" value={title} onChange={...} />}
 *   </FormField>
 */
export default function FormField({ label, id, required = false, description, error, count, children, className = '' }: Props) {
  const autoId = useId()
  const fieldId = id ?? `field-${autoId}`
  const descriptionId = `${fieldId}-description`
  const errorId = `${fieldId}-error`
  const countId = `${fieldId}-count`
  const over = count ? count.value > count.max : false

  const describedBy = [error ? errorId : '', description ? descriptionId : '', count ? countId : ''].filter(Boolean).join(' ')

  const control: FieldControlProps = {
    id: fieldId,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    ...(error ? { 'aria-invalid': true as const } : {}),
    ...(required ? { 'aria-required': true as const } : {}),
  }

  return (
    <div className={className}>
      <label htmlFor={fieldId} className="flex items-baseline gap-2 font-medium">
        {label}
        <span className={`text-sm font-normal ${required ? 'text-vermilion' : 'text-ink-muted'}`}>{required ? '必填' : '選填'}</span>
      </label>
      {description && (
        <p id={descriptionId} className="mt-1 text-[0.9375rem] text-ink-muted">
          {description}
        </p>
      )}
      <div className="mt-2">{children(control)}</div>
      {(error || count) && (
        <div className="mt-1.5 flex items-start justify-between gap-4">
          {error ? (
            <p id={errorId} className="text-[0.9375rem] text-vermilion">
              {error}
            </p>
          ) : (
            <span />
          )}
          {count && (
            <p id={countId} className={`shrink-0 text-[0.9375rem] tabular-nums ${over ? 'text-vermilion' : 'text-ink-muted'}`}>
              {count.value}／{count.max}
              {over && <span className="sr-only">，已超過字數上限</span>}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
