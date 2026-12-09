import { useId, useState, type FormEvent } from 'react'
import { Search, X } from 'lucide-react'
import { DEITY_CATEGORIES, DEITY_CATEGORY_LABELS } from './model/payloads'

export type ContentFilterKey = 'q' | 'status' | 'draft' | 'archived' | 'category' | 'dateFrom' | 'dateTo'
export type ContentFilterValues = Record<ContentFilterKey, string>

interface Props {
  values: ContentFilterValues
  /** 神明：顯示分類篩選 */
  showCategory: boolean
  /** 活動：顯示日期區間 */
  showDates: boolean
  active: boolean
  onChange: (values: Partial<ContentFilterValues>) => void
  onClear: () => void
}

const control = 'h-11 w-full rounded-[2px] border border-line-strong bg-white px-3 focus-visible:border-vermilion'

/**
 * 內容列表篩選：關鍵字、公開狀態、草稿狀態（未發布修改、待審）、封存、分類與活動日期。
 * 下拉與日期即時套用；關鍵字按「搜尋」或 Enter 才套用。
 */
export default function ContentListFilters({ values, showCategory, showDates, active, onChange, onClear }: Props) {
  const id = useId()
  const [q, setQ] = useState(values.q)
  const [syncedQ, setSyncedQ] = useState(values.q)
  // 網址變動（返回上一頁、清除篩選）時，同步搜尋框內容
  if (syncedQ !== values.q) {
    setSyncedQ(values.q)
    setQ(values.q)
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    onChange({ q })
  }

  const rangeInvalid = Boolean(values.dateFrom && values.dateTo && values.dateFrom > values.dateTo)

  return (
    <form role="search" aria-label="篩選內容" onSubmit={submit} className="mb-6 border border-line bg-paper-2/50 p-4 md:p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-q`} className="font-medium">
            搜尋
          </label>
          <div className="mt-1.5 flex gap-2">
            <input id={`${id}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名稱、標題或網址代稱" className={control} />
            <button type="submit" className="btn btn-outline btn-sm shrink-0">
              <Search size={16} aria-hidden="true" />
              搜尋
            </button>
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-status`} className="font-medium">
            公開狀態
          </label>
          <select id={`${id}-status`} value={values.status} onChange={(e) => onChange({ status: e.target.value })} className={`${control} mt-1.5`}>
            <option value="">全部</option>
            <option value="PUBLISHED">已發布</option>
            <option value="UNPUBLISHED">未發布或已下架</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-draft`} className="font-medium">
            草稿狀態
          </label>
          <select id={`${id}-draft`} value={values.draft} onChange={(e) => onChange({ draft: e.target.value })} className={`${control} mt-1.5`}>
            <option value="">全部</option>
            <option value="changes">有未發布修改</option>
            <option value="review">待審</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-archived`} className="font-medium">
            封存
          </label>
          <select id={`${id}-archived`} value={values.archived} onChange={(e) => onChange({ archived: e.target.value })} className={`${control} mt-1.5`}>
            <option value="">不含已封存</option>
            <option value="true">只看已封存</option>
          </select>
        </div>
        {showCategory && (
          <div>
            <label htmlFor={`${id}-category`} className="font-medium">
              分類
            </label>
            <select id={`${id}-category`} value={values.category} onChange={(e) => onChange({ category: e.target.value })} className={`${control} mt-1.5`}>
              <option value="">全部分類</option>
              {DEITY_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {DEITY_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </div>
        )}
        {showDates && (
          <fieldset className="min-w-0 sm:col-span-2">
            <legend className="font-medium">活動日期</legend>
            <div className="mt-1.5 flex items-center gap-2">
              <label htmlFor={`${id}-from`} className="sr-only">
                起日
              </label>
              <input
                id={`${id}-from`}
                type="date"
                value={values.dateFrom}
                max={values.dateTo || undefined}
                onChange={(e) => onChange({ dateFrom: e.target.value })}
                aria-invalid={rangeInvalid ? true : undefined}
                className={`${control} min-w-0`}
              />
              <span aria-hidden="true">–</span>
              <label htmlFor={`${id}-to`} className="sr-only">
                迄日
              </label>
              <input
                id={`${id}-to`}
                type="date"
                value={values.dateTo}
                min={values.dateFrom || undefined}
                onChange={(e) => onChange({ dateTo: e.target.value })}
                aria-invalid={rangeInvalid ? true : undefined}
                className={`${control} min-w-0`}
              />
            </div>
            {rangeInvalid && <p className="mt-1.5 text-[0.9375rem] text-vermilion">起日不可晚於迄日。</p>}
          </fieldset>
        )}
      </div>
      {active && (
        <button type="button" onClick={onClear} className="text-link mt-4 inline-flex min-h-10 items-center gap-1">
          <X size={16} aria-hidden="true" />
          清除全部篩選
        </button>
      )}
    </form>
  )
}
