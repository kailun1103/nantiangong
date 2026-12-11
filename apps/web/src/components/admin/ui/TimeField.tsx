import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, Clock } from 'lucide-react'
import FormField from './FormField'
import { anchorIndex, isTime, parseTimeInput, timeOptions, typingTarget } from './timeInput'

interface Props {
  label: string
  /** '' 或 24 小時制 HH:mm */
  value: string
  /** 只在確定時呼叫（選了選項、按 Enter、離開欄位），值一定是 '' 或 HH:mm */
  onChange: (value: string) => void
  /** 結束時間欄位傳開始時間：選單只列晚於它的時間，並標示活動長度 */
  after?: string | null
  required?: boolean
  description?: ReactNode
  error?: string
  disabled?: boolean
  readOnly?: boolean
  className?: string
}

/** PageUp／PageDown 一次移動一小時（12 格） */
const PAGE = 12

function formatProblem(text: string, kept: string): string {
  const example = '可輸入 0930 或 09:30。'
  return kept ? `看不懂「${text}」，已還原為 ${kept}。${example}` : `看不懂「${text}」。${example}`
}

/**
 * 後台時間欄位：24 小時制，可直接輸入（0930、9點半、下午3點），也可從下拉選單挑選。
 * 選單整天每 5 分鐘一格（打開時先捲到目前的時間或 09:00）；結束時間欄位只列開始之後的時間並標示長度。
 * 不用瀏覽器內建的 time 輸入：各瀏覽器長相不同、會依系統顯示上午／下午、分鐘要逐格捲動。
 *
 * 互動（WAI-ARIA combobox，選單不篩選）：
 * - 打字：選單跳到最接近的時間，Enter 或離開欄位時確定
 * - ↑↓ 打開選單或逐格移動，PageUp／PageDown 一次一小時，Enter 確定，Esc 關閉選單或取消這次輸入
 */
export default function TimeField({
  label,
  value,
  onChange,
  after,
  required = false,
  description,
  error,
  disabled = false,
  readOnly = false,
  className,
}: Props) {
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  /** 下一次要捲到的選項：打開或打字跳轉時置中，方向鍵移動時只捲到看得見 */
  const scrollTarget = useRef<{ index: number; mode: 'center' | 'nearest' } | null>(null)
  /** 正在輸入、尚未確定的文字；null 表示顯示 value */
  const [draft, setDraft] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  /** 每次要求捲動都加一，讓同一個 active 也會重新捲動 */
  const [scrollTick, setScrollTick] = useState(0)

  const options = useMemo(() => timeOptions(isTime(after ?? '') ? after : null), [after])
  const locked = disabled || readOnly
  const optionId = (index: number) => `${listId}-${index}`

  useLayoutEffect(() => {
    const list = listRef.current
    const target = scrollTarget.current
    if (!open || !list || !target) return
    scrollTarget.current = null
    const item = list.children[target.index] as HTMLElement | undefined
    if (!item) return
    if (target.mode === 'center') {
      list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2
    } else if (item.offsetTop < list.scrollTop) {
      list.scrollTop = item.offsetTop
    } else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight
    }
  }, [open, active, scrollTick])

  function scrollTo(index: number, mode: 'center' | 'nearest') {
    scrollTarget.current = { index, mode }
    setScrollTick((n) => n + 1)
  }

  /** 捲到最接近 time 的一格；highlight 且剛好在格上時才標示為目前選項 */
  function jumpTo(time: string, highlight = true) {
    scrollTo(anchorIndex(options, time, after), 'center')
    setActive(highlight ? options.findIndex((o) => o.value === time) : -1)
  }

  function openList() {
    if (locked || options.length === 0) return
    jumpTo(parseTimeInput(draft ?? value) ?? '')
    setOpen(true)
  }

  function close() {
    setOpen(false)
    setActive(-1)
  }

  function choose(next: string) {
    setDraft(null)
    setProblem(null)
    close()
    if (next !== value) onChange(next)
  }

  /** 確定輸入的文字；看不懂時 keep 決定保留文字讓使用者修改，或還原成原本的時間 */
  function commit(text: string, keep: boolean): boolean {
    const parsed = parseTimeInput(text)
    if (parsed === null) {
      setProblem(formatProblem(text.trim(), value))
      if (!keep) setDraft(null)
      return false
    }
    choose(parsed)
    return true
  }

  function move(delta: number) {
    if (!open) {
      openList()
      return
    }
    let next = active + delta
    if (active < 0) {
      // 還沒有目前選項（沒填或不在格上）：往下到下一格，往上到前一格
      const current = parseTimeInput(draft ?? value) ?? ''
      next = anchorIndex(options, current, after)
      if (delta < 0 && current && options[next].value > current) next -= 1
    }
    next = Math.max(0, Math.min(options.length - 1, next))
    scrollTo(next, 'nearest')
    setActive(next)
    setDraft(options[next].value)
    setProblem(null)
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (locked) return
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        e.preventDefault()
        if (e.altKey) {
          if (open) close()
          else openList()
        } else move(e.key === 'ArrowDown' ? 1 : -1)
        break
      case 'PageDown':
      case 'PageUp':
        if (!open) break
        e.preventDefault()
        move(e.key === 'PageDown' ? PAGE : -PAGE)
        break
      case 'Enter':
        // 有未確定的輸入或選單開著時，Enter 只確定時間，不送出表單
        if (draft !== null) {
          e.preventDefault()
          if (commit(draft, true)) close()
        } else if (open) {
          e.preventDefault()
          close()
        }
        break
      case 'Escape':
        if (open) {
          e.preventDefault()
          e.stopPropagation()
          close()
        } else if (draft !== null) {
          e.preventDefault()
          setDraft(null)
          setProblem(null)
        }
        break
    }
  }

  function onType(text: string) {
    setDraft(text)
    setProblem(null)
    const target = typingTarget(text)
    if (!target || locked || options.length === 0) {
      setActive(-1)
      return
    }
    jumpTo(target.time, target.exact)
    setOpen(true)
  }

  function onBlur() {
    close()
    if (draft !== null) commit(draft, false)
  }

  return (
    <FormField label={label} required={required} description={description} error={problem ?? error} className={className}>
      {(control) => (
        <div className="relative">
          <input
            {...control}
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="none"
            aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            placeholder="例如 09:30"
            value={draft ?? value}
            disabled={disabled}
            readOnly={readOnly}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
            onClick={() => {
              if (!open) openList()
            }}
            className="field pr-12 tabular-nums disabled:bg-paper-2"
          />
          {!locked && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`${open ? '關閉' : '開啟'}${label}選單`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (open) close()
                else {
                  inputRef.current?.focus()
                  openList()
                }
              }}
              className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-ink-muted hover:text-ink"
            >
              <Clock size={18} aria-hidden="true" />
            </button>
          )}
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={`選擇${label}`}
            hidden={!open}
            onMouseDown={(e) => e.preventDefault()}
            className="absolute left-0 top-full z-30 mt-1 max-h-72 w-max min-w-full overflow-y-auto border border-line-strong bg-white py-1 shadow-[0_12px_28px_-12px_rgb(43_43_43/0.35)]"
          >
            {options.map((option, index) => {
              const current = option.value === value
              return (
                <li
                  key={option.value}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === active}
                  onClick={() => choose(option.value)}
                  className={`flex min-h-10 cursor-pointer items-center gap-1 whitespace-nowrap px-4 py-1.5 hover:bg-paper-2 ${index === active ? 'bg-paper-2' : ''} ${current ? 'font-medium text-vermilion' : ''}`}
                >
                  <span className="tabular-nums">{option.value}</span>
                  {option.duration && <span className={current ? '' : 'text-ink-muted'}>（{option.duration}）</span>}
                  {current && (
                    <>
                      <Check size={16} aria-hidden="true" className="ml-auto shrink-0" />
                      <span className="sr-only">（目前的時間）</span>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </FormField>
  )
}
