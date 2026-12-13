import { useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { charCount } from '../model/validation'

interface Props {
  label: string
  /** 單一項目的名稱，例如「適用情況」「準備事項」 */
  itemLabel: string
  description?: string
  items: string[]
  onChange: (items: string[]) => void
  maxItems: number
  maxItemLength: number
  /** 整個清單的錯誤 */
  error?: string
  /** 各項目的錯誤（索引 → 訊息） */
  itemErrors?: Record<number, string>
  readOnly?: boolean
}

/**
 * 可新增、刪除與排序的文字清單（服務的適用情況、準備事項等）。
 * 每項有字數提示；上移／下移以按鈕操作，鍵盤可完成，移動後焦點跟著項目。
 */
export default function StringListField({
  label,
  itemLabel,
  description,
  items,
  onChange,
  maxItems,
  maxItemLength,
  error,
  itemErrors = {},
  readOnly = false,
}: Props) {
  const id = useId()
  const listRef = useRef<HTMLOListElement>(null)
  const [announcement, setAnnouncement] = useState('')

  function focusItem(index: number, selector: string) {
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(`[data-item-index="${index}"] ${selector}`)?.focus()
    })
  }

  function update(index: number, value: string) {
    onChange(items.map((item, i) => (i === index ? value : item)))
  }

  function move(index: number, offset: -1 | 1) {
    const target = index + offset
    if (target < 0 || target >= items.length) return
    const next = [...items]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
    setAnnouncement(`已將第 ${index + 1} 項移到第 ${target + 1} 項`)
    focusItem(target, offset < 0 ? '[data-move="up"]' : '[data-move="down"]')
  }

  function remove(index: number) {
    onChange(items.filter((_, i) => i !== index))
    setAnnouncement(`已刪除第 ${index + 1} 項`)
    if (items.length > 1) focusItem(Math.min(index, items.length - 2), 'input')
  }

  function add() {
    onChange([...items, ''])
    focusItem(items.length, 'input')
  }

  // 整個清單的錯誤：群組標示 aria-invalid 並可被聚焦，「聚焦第一個錯誤」才移得到這裡
  return (
    <fieldset
      aria-describedby={[description ? `${id}-description` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined}
      aria-invalid={error ? true : undefined}
      tabIndex={error ? -1 : undefined}
      className="min-w-0"
    >
      <legend className="flex items-baseline gap-2 font-medium">
        {label}
        <span className="text-sm font-normal text-ink-muted">選填，最多 {maxItems} 項</span>
      </legend>
      {description && (
        <p id={`${id}-description`} className="mt-1 text-[0.9375rem] text-ink-muted">
          {description}
        </p>
      )}
      {items.length > 0 && (
        <ol ref={listRef} className="mt-2 flex flex-col gap-3">
          {items.map((item, index) => {
            const length = charCount(item)
            const itemError = itemErrors[index]
            const inputId = `${id}-item-${index}`
            return (
              <li key={index} data-item-index={index} className="flex flex-col gap-1">
                <div className="flex items-start gap-2">
                  <label htmlFor={inputId} className="sr-only">
                    {itemLabel}第 {index + 1} 項
                  </label>
                  <span aria-hidden="true" className="mt-3.5 w-6 shrink-0 text-right text-ink-muted tabular-nums">
                    {index + 1}.
                  </span>
                  <input
                    id={inputId}
                    type="text"
                    value={item}
                    readOnly={readOnly}
                    onChange={(e) => update(index, e.target.value)}
                    aria-invalid={itemError || length > maxItemLength ? true : undefined}
                    aria-describedby={`${inputId}-count${itemError ? ` ${inputId}-error` : ''}`}
                    className="field min-w-0 flex-1"
                  />
                  {!readOnly && (
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        data-move="up"
                        onClick={() => move(index, -1)}
                        disabled={index === 0}
                        className="inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-ink disabled:opacity-40 max-sm:size-11"
                      >
                        <ArrowUp size={16} aria-hidden="true" />
                        <span className="sr-only">上移第 {index + 1} 項</span>
                      </button>
                      <button
                        type="button"
                        data-move="down"
                        onClick={() => move(index, 1)}
                        disabled={index === items.length - 1}
                        className="inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-ink disabled:opacity-40 max-sm:size-11"
                      >
                        <ArrowDown size={16} aria-hidden="true" />
                        <span className="sr-only">下移第 {index + 1} 項</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(index)}
                        className="inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-vermilion hover:text-vermilion max-sm:size-11"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                        <span className="sr-only">刪除第 {index + 1} 項</span>
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex justify-between gap-4 pl-8">
                  {itemError ? (
                    <p id={`${inputId}-error`} className="text-[0.9375rem] text-vermilion">
                      {itemError}
                    </p>
                  ) : (
                    <span />
                  )}
                  <p id={`${inputId}-count`} className={`text-sm tabular-nums ${length > maxItemLength ? 'text-vermilion' : 'text-ink-muted'}`}>
                    {length}／{maxItemLength}
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {!readOnly && (
        <button type="button" onClick={add} disabled={items.length >= maxItems} className="btn btn-outline btn-sm mt-3">
          <Plus size={16} aria-hidden="true" />
          新增{itemLabel}
        </button>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[0.9375rem] text-vermilion">
          {error}
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </fieldset>
  )
}
