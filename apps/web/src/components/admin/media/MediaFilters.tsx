import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Search, X } from 'lucide-react'
import { MEDIA_STATUS_LABELS } from './mediaFormat'

export type MediaFilterKey = 'q' | 'category' | 'tag' | 'status' | 'usage' | 'trashed'
export type MediaFilterValues = Record<MediaFilterKey, string>

interface Props {
  values: MediaFilterValues
  categories: string[]
  tags: string[]
  active: boolean
  onChange: (values: Partial<MediaFilterValues>) => void
  onClear: () => void
}

const control = 'h-11 w-full rounded-[2px] border border-line-strong bg-white px-3 focus-visible:border-vermilion'

/**
 * 媒體庫篩選：名稱／原檔名、分類、標籤、處理狀態、使用中／未引用；條件寫入網址。
 * 下拉即時套用；文字搜尋按「搜尋」或 Enter 才套用。
 */
export default function MediaFilters({ values, categories, tags, active, onChange, onClear }: Props) {
  const id = useId()
  const [q, setQ] = useState(values.q)
  const [syncedQ, setSyncedQ] = useState(values.q)
  // 網址變動（返回上一頁、清除篩選）時同步搜尋框
  if (syncedQ !== values.q) {
    setSyncedQ(values.q)
    setQ(values.q)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    onChange({ q })
  }

  return (
    <form role="search" aria-label="篩選媒體" onSubmit={submit} className="mb-4 border border-line bg-paper-2/50 p-4 md:p-5">
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 lg:grid-cols-6">
        <div className="col-span-2">
          <label htmlFor={`${id}-q`} className="font-medium">
            搜尋
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id={`${id}-q`}
              type="search"
              value={q}
              maxLength={100}
              onChange={(event) => setQ(event.target.value)}
              placeholder="名稱或原檔名"
              className={control}
            />
            <button type="submit" className="btn btn-outline btn-sm shrink-0">
              <Search size={16} aria-hidden="true" />
              <span className="max-sm:sr-only">搜尋</span>
            </button>
          </div>
        </div>
        <FilterSelect id={`${id}-category`} label="分類" value={values.category} onChange={(category) => onChange({ category })}>
          <option value="">全部分類</option>
          {withCurrent(categories, values.category).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id={`${id}-tag`} label="標籤" value={values.tag} onChange={(tag) => onChange({ tag })}>
          <option value="">全部標籤</option>
          {withCurrent(tags, values.tag).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id={`${id}-status`} label="處理狀態" value={values.status} onChange={(status) => onChange({ status })}>
          <option value="">全部狀態</option>
          {Object.entries(MEDIA_STATUS_LABELS).map(([status, label]) => (
            <option key={status} value={status}>
              {label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id={`${id}-usage`} label="使用狀態" value={values.usage} onChange={(usage) => onChange({ usage })}>
          <option value="">全部</option>
          <option value="IN_USE">使用中</option>
          <option value="UNUSED">未引用</option>
        </FilterSelect>
      </div>
      {active && (
        <button type="button" onClick={onClear} className="mt-3 inline-flex min-h-10 items-center gap-1 text-[0.9375rem] text-vermilion underline-offset-4 hover:underline">
          <X size={16} aria-hidden="true" />
          清除篩選
        </button>
      )}
    </form>
  )
}

/** 網址帶入的值不在清單時也列出，避免下拉顯示錯誤 */
function withCurrent(options: string[], current: string): string[] {
  return current && !options.includes(current) ? [current, ...options] : options
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  children,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <div>
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} className={`${control} mt-1.5`}>
        {children}
      </select>
    </div>
  )
}
