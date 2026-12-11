import { Suspense, lazy, useId, useMemo, type ReactNode } from 'react'
import { RICH_TEXT_LIMITS, type RichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import { richTextIssues, richTextStats } from '../../../../lib/rich-text-editor/normalize'

// 編輯器（Tiptap）只在後台編輯頁需要時才下載
const RichTextEditor = lazy(() => import('../editor/RichTextEditor'))

interface Props {
  label: string
  required?: boolean
  description?: ReactNode
  /** 伺服器回傳的欄位錯誤 */
  error?: string
  value: RichTextDoc
  onChange: (doc: RichTextDoc) => void
  readOnly?: boolean
  /** 提供插入媒體庫圖片（預設提供） */
  allowImages?: boolean
  /** 提供大標題／小標題（預設提供）；官網把內容放在窄欄或已有標題的區塊時關閉 */
  allowHeadings?: boolean
  /** 編輯器空白時的提示文字，例如要寫哪些內容 */
  placeholder?: string
}

const formatNumber = (value: number) => value.toLocaleString('en-US')

/** 長文欄位：標籤、說明、編輯器、字數／大小與格式提示 */
export default function RichTextField({
  label,
  required = false,
  description,
  error,
  value,
  onChange,
  readOnly,
  allowImages,
  allowHeadings = true,
  placeholder,
}: Props) {
  const id = useId()
  const editorId = `rich-${id}`
  const labelId = `${editorId}-label`
  const stats = useMemo(() => richTextStats(value), [value])
  const issues = useMemo(() => richTextIssues(value, stats), [value, stats])
  const over = stats.textLength > RICH_TEXT_LIMITS.maxTextLength
  const describedBy = [error ? `${editorId}-error` : '', description ? `${editorId}-description` : '', `${editorId}-count`]
    .filter(Boolean)
    .join(' ')

  return (
    <div>
      <p id={labelId} className="flex items-baseline gap-2 font-medium">
        {label}
        <span className={`text-sm font-normal ${required ? 'text-vermilion' : 'text-ink-muted'}`}>{required ? '必填' : '選填'}</span>
      </p>
      {description && (
        <p id={`${editorId}-description`} className="mt-1 text-[0.9375rem] text-ink-muted">
          {description}
        </p>
      )}
      <div className="mt-2">
        <Suspense
          fallback={
            <div className={`${allowHeadings ? 'min-h-72' : 'min-h-56'} border border-line-strong bg-paper-2`} role="status" aria-label="編輯器載入中" />
          }
        >
          <RichTextEditor
            id={editorId}
            labelId={labelId}
            label={label}
            describedBy={describedBy}
            invalid={Boolean(error) || issues.length > 0}
            initialValue={value}
            onChange={onChange}
            readOnly={readOnly}
            allowImages={allowImages}
            allowHeadings={allowHeadings}
            placeholder={placeholder}
          />
        </Suspense>
      </div>
      <div className="mt-1.5 flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          {error && (
            <p id={`${editorId}-error`} className="text-[0.9375rem] text-vermilion">
              {error}
            </p>
          )}
          {issues.length > 0 && (
            <ul className="text-[0.9375rem] text-vermilion">
              {issues.map((issue) => (
                <li key={issue.code}>{issue.message}</li>
              ))}
            </ul>
          )}
        </div>
        <p id={`${editorId}-count`} className={`shrink-0 text-[0.9375rem] tabular-nums ${over ? 'text-vermilion' : 'text-ink-muted'}`}>
          字數 {formatNumber(stats.textLength)}／{formatNumber(RICH_TEXT_LIMITS.maxTextLength)}
          {stats.imageCount > 0 && `，圖片 ${stats.imageCount} 張`}
          {over && <span className="sr-only">，已超過字數上限</span>}
        </p>
      </div>
    </div>
  )
}
