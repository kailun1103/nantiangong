import type { ReactNode } from 'react'
import FormField from '../../ui/FormField'
import { charCount } from '../model/validation'

interface Props {
  label: string
  value: string
  onChange: (value: string) => void
  /** 字數上限（顯示字數提示） */
  max?: number
  required?: boolean
  description?: ReactNode
  error?: string
  /** 多行文字的行數；未指定為單行 */
  rows?: number
  readOnly?: boolean
  type?: 'text' | 'date' | 'time' | 'tel' | 'url' | 'number'
  inputMode?: 'text' | 'url' | 'tel' | 'numeric'
  placeholder?: string
  className?: string
}

/** 單行或多行文字欄位：標籤、必填／選填、說明、字數與錯誤（以 FormField 呈現） */
export default function TextField({
  label,
  value,
  onChange,
  max,
  required = false,
  description,
  error,
  rows,
  readOnly = false,
  type = 'text',
  inputMode,
  placeholder,
  className,
}: Props) {
  return (
    <FormField
      label={label}
      required={required}
      description={description}
      error={error}
      // 以字元（code point）計算，與後端字數上限一致
      count={max !== undefined ? { value: charCount(value), max } : undefined}
      className={className}
    >
      {(control) =>
        rows ? (
          <textarea
            {...control}
            rows={rows}
            value={value}
            readOnly={readOnly}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            className="field resize-y"
          />
        ) : (
          <input
            {...control}
            type={type}
            value={value}
            readOnly={readOnly}
            inputMode={inputMode}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            className="field"
          />
        )
      }
    </FormField>
  )
}
