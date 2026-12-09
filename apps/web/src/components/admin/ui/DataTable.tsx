import { useId, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import type { ListSort } from './listParams'

export interface DataTableColumn<Row> {
  /** 欄位識別，React key 用 */
  key: string
  /** 欄名；桌面為表頭，手機卡片為標籤 */
  header: string
  cell: (row: Row) => ReactNode
  /** 可排序時填 API 的排序鍵 */
  sortKey?: string
  /** 手機卡片不重複顯示（例如已作為卡片標題） */
  hideOnCard?: boolean
  /** 桌面表格不顯示（例如桌面已合併在其他欄，只在手機卡片分開列出） */
  hideOnTable?: boolean
  align?: 'start' | 'end'
  /** 套在桌面表格儲存格，例如固定寬度 */
  className?: string
}

interface Props<Row> {
  /** 表格說明（讀屏軟體用，畫面上不顯示） */
  caption: string
  columns: DataTableColumn<Row>[]
  rows: Row[]
  getRowKey: (row: Row) => string
  /** 手機卡片標題；預設使用第一欄 */
  cardTitle?: (row: Row) => ReactNode
  /** 每列的操作（連結或按鈕），桌面放最後一欄、手機放卡片底部 */
  actions?: (row: Row) => ReactNode
  /** 桌面表格是否也顯示操作欄；欄位已有連到詳細頁的連結、只需在手機卡片補按鈕時設 false，節省桌面寬度 */
  actionsOnTable?: boolean
  /** 目前排序；搭配 useListParams 時傳 list.sort 與 list.setSort */
  sort?: ListSort | null
  onSortChange?: (sort: ListSort) => void
  className?: string
}

function SortIcon({ active, direction }: { active: boolean; direction?: ListSort['direction'] }) {
  if (!active) return <ArrowUpDown size={14} aria-hidden="true" className="text-ink-muted" />
  return direction === 'desc' ? <ArrowDown size={14} aria-hidden="true" /> : <ArrowUp size={14} aria-hidden="true" />
}

/**
 * 資料表：桌面為有欄名的表格（可排序欄以按鈕切換，aria-sort 標示狀態）；
 * 手機（md 以下）改為卡片清單，每個欄位以「欄名：值」呈現，不讓整頁橫向捲動。
 * 兩種版面以 CSS 切換，隱藏的一份不會被讀屏軟體或 Tab 鍵讀到；儲存格內請勿使用固定 id。
 */
export default function DataTable<Row>({
  caption,
  columns,
  rows,
  getRowKey,
  cardTitle,
  actions,
  actionsOnTable = true,
  sort,
  onSortChange,
  className = '',
}: Props<Row>) {
  const tableColumns = columns.filter((column) => !column.hideOnTable)
  const tableActions = actionsOnTable ? actions : undefined
  const [firstColumn, ...restColumns] = columns
  const titleOf = cardTitle ?? ((row: Row) => firstColumn?.cell(row))
  const cardColumns = cardTitle ? columns : restColumns
  const sortable = columns.filter((column) => column.sortKey)
  const sortSelectId = useId()

  /** 點同一欄在升冪／降冪間切換，換欄從升冪開始 */
  function nextSort(sortKey: string): ListSort {
    return { key: sortKey, direction: sort?.key === sortKey && sort.direction === 'asc' ? 'desc' : 'asc' }
  }

  return (
    <div className={className}>
      {/* 桌面：表格；欄位過多時只在表格容器內捲動 */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b-2 border-ink">
              {tableColumns.map((column) => {
                const active = Boolean(column.sortKey) && sort?.key === column.sortKey
                const ariaSort = active ? (sort?.direction === 'desc' ? 'descending' : 'ascending') : undefined
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={`px-3 py-3 font-medium whitespace-nowrap text-ink-soft ${column.align === 'end' ? 'text-right' : ''} ${column.className ?? ''}`}
                  >
                    {column.sortKey && onSortChange ? (
                      <button
                        type="button"
                        onClick={() => column.sortKey && onSortChange(nextSort(column.sortKey))}
                        className="inline-flex min-h-9 items-center gap-1.5 hover:text-vermilion"
                      >
                        {column.header}
                        <SortIcon active={active} direction={sort?.direction} />
                        <span className="sr-only">（依此欄排序）</span>
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                )
              })}
              {tableActions && (
                <th scope="col" className="px-3 py-3 text-right font-medium whitespace-nowrap text-ink-soft">
                  操作
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={getRowKey(row)} className="border-b border-line align-top hover:bg-paper-2/60">
                {tableColumns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-3 py-3 ${column.align === 'end' ? 'text-right tabular-nums' : ''} ${column.className ?? ''}`}
                  >
                    {column.cell(row)}
                  </td>
                ))}
                {tableActions && (
                  <td className="px-3 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-2">{tableActions(row)}</div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 手機：卡片清單；排序改用下拉選單 */}
      {onSortChange && sortable.length > 0 && (
        <div className="mb-3 flex items-center gap-2 md:hidden">
          <label htmlFor={sortSelectId} className="text-ink-soft">
            排序
          </label>
          <select
            id={sortSelectId}
            value={sort ? `${sort.key}:${sort.direction}` : ''}
            onChange={(e) => {
              const [key, direction] = e.target.value.split(':')
              if (key && (direction === 'asc' || direction === 'desc')) onSortChange({ key, direction })
            }}
            className="h-10 min-w-0 flex-1 rounded-[2px] border border-line-strong bg-white px-2"
          >
            {!sort && <option value="">預設排序</option>}
            {sortable.flatMap((column) => [
              <option key={`${column.key}-asc`} value={`${column.sortKey}:asc`}>
                {column.header}（升冪）
              </option>,
              <option key={`${column.key}-desc`} value={`${column.sortKey}:desc`}>
                {column.header}（降冪）
              </option>,
            ])}
          </select>
        </div>
      )}
      <ul aria-label={caption} className="border-t border-line md:hidden">
        {rows.map((row) => (
          <li key={getRowKey(row)} className="border-b border-line py-4">
            <div className="font-medium break-words text-ink">{titleOf(row)}</div>
            {cardColumns.some((column) => !column.hideOnCard) && (
              <dl className="mt-2 grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1 text-[0.9375rem]">
                {cardColumns
                  .filter((column) => !column.hideOnCard)
                  .map((column) => (
                    <div key={column.key} className="contents">
                      <dt className="text-ink-muted">{column.header}</dt>
                      <dd className="min-w-0 break-words">{column.cell(row)}</dd>
                    </div>
                  ))}
              </dl>
            )}
            {actions && <div className="mt-3 flex flex-wrap gap-2">{actions(row)}</div>}
          </li>
        ))}
      </ul>
    </div>
  )
}
