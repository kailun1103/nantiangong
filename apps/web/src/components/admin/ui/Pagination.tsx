import { useId } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PAGE_SIZES, isPageSize, pageWindow, type PageSize } from './listParams'

interface Props {
  page: number
  pageSize: PageSize
  total: number
  onPageChange: (page: number) => void
  /** 提供時顯示每頁筆數選單（20／50／100） */
  onPageSizeChange?: (size: PageSize) => void
  className?: string
}

const pageButton =
  'inline-flex size-10 items-center justify-center rounded-[2px] border tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40'

/** 分頁：總筆數、目前範圍、上一頁／下一頁、頁碼與每頁筆數 */
export default function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange, className = '' }: Props) {
  const sizeId = useId()
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const current = Math.min(Math.max(1, page), totalPages)
  const from = total === 0 ? 0 : (current - 1) * pageSize + 1
  const to = Math.min(current * pageSize, total)

  return (
    <nav aria-label="分頁" className={`flex flex-col gap-4 border-t border-line pt-4 md:flex-row md:items-center md:justify-between ${className}`}>
      <p className="text-ink-soft">
        共 {total} 筆{total > 0 && `，顯示第 ${from}–${to} 筆`}
      </p>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {onPageSizeChange && (
          <div className="flex items-center gap-2">
            <label htmlFor={sizeId} className="text-ink-soft">
              每頁筆數
            </label>
            <select
              id={sizeId}
              value={pageSize}
              onChange={(e) => {
                const size = Number(e.target.value)
                if (isPageSize(size)) onPageSizeChange(size)
              }}
              className="h-10 rounded-[2px] border border-line-strong bg-white px-2"
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
        )}

        {totalPages > 1 && (
          <ul className="flex items-center gap-1">
            <li>
              <button
                type="button"
                onClick={() => onPageChange(current - 1)}
                disabled={current <= 1}
                className={`${pageButton} border-line-strong hover:border-ink`}
              >
                <ChevronLeft size={18} aria-hidden="true" />
                <span className="sr-only">上一頁</span>
              </button>
            </li>
            {pageWindow(current, totalPages).map((item, i) =>
              item === 'gap' ? (
                <li key={`gap-${i}`} aria-hidden="true" className="hidden px-1 text-ink-muted sm:block">
                  …
                </li>
              ) : (
                <li key={item} className="hidden sm:block">
                  <button
                    type="button"
                    onClick={() => onPageChange(item)}
                    aria-current={item === current ? 'page' : undefined}
                    aria-label={`第 ${item} 頁`}
                    className={`${pageButton} ${
                      item === current ? 'border-vermilion bg-vermilion text-white' : 'border-line-strong hover:border-ink'
                    }`}
                  >
                    {item}
                  </button>
                </li>
              ),
            )}
            <li className="px-2 text-ink-soft tabular-nums sm:hidden">
              {current}／{totalPages} 頁
            </li>
            <li>
              <button
                type="button"
                onClick={() => onPageChange(current + 1)}
                disabled={current >= totalPages}
                className={`${pageButton} border-line-strong hover:border-ink`}
              >
                <ChevronRight size={18} aria-hidden="true" />
                <span className="sr-only">下一頁</span>
              </button>
            </li>
          </ul>
        )}
      </div>
    </nav>
  )
}
