import { useSearchParams } from 'react-router'
import {
  DEFAULT_PAGE_SIZE,
  hasActiveFilters,
  parseListParams,
  toListQuery,
  type ListParamsConfig,
  type ListSort,
  type PageSize,
} from './listParams'

/**
 * 列表參數與網址同步。用法：
 *   const LIST_CONFIG = { filters: { status: '', q: '' }, sortKeys: ['createdAt'], defaultSort: { key: 'createdAt', direction: 'desc' } } satisfies ListParamsConfig<'status' | 'q'>
 *   const list = useListParams(LIST_CONFIG)
 *   useQuery({ queryKey: ['appointments', 'list', list.query], queryFn: () => fetchList(list.query) })
 * - 改篩選、每頁筆數或排序會回到第 1 頁；
 * - 換頁、排序會留下瀏覽紀錄（上一頁回到前一個狀態），篩選以取代方式更新，避免輸入時產生大量紀錄。
 */
export function useListParams<F extends string>(config: ListParamsConfig<F>) {
  const [searchParams, setSearchParams] = useSearchParams()
  const params = parseListParams(searchParams, config)

  function update(mutate: (next: URLSearchParams) => void, replace: boolean) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        mutate(next)
        return next
      },
      { replace, preventScrollReset: true },
    )
  }

  function writeFilter(next: URLSearchParams, name: F, value: string) {
    const trimmed = value.trim()
    if (trimmed === config.filters[name]) next.delete(name)
    else next.set(name, trimmed)
  }

  return {
    ...params,
    /** 傳給 API 與 Query key 的參數 */
    query: toListQuery(params),
    hasActiveFilters: hasActiveFilters(params, config),

    setFilter(name: F, value: string) {
      update((next) => {
        writeFilter(next, name, value)
        next.delete('page')
      }, true)
    },

    setFilters(values: Partial<Record<F, string>>) {
      update((next) => {
        for (const name in values) {
          const value = values[name]
          if (value !== undefined) writeFilter(next, name, value)
        }
        next.delete('page')
      }, true)
    },

    clearFilters() {
      update((next) => {
        for (const name in config.filters) next.delete(name)
        next.delete('page')
      }, false)
    },

    setPage(page: number) {
      update((next) => {
        if (page <= 1) next.delete('page')
        else next.set('page', String(Math.floor(page)))
      }, false)
    },

    setPageSize(size: PageSize) {
      update((next) => {
        if (size === DEFAULT_PAGE_SIZE) next.delete('pageSize')
        else next.set('pageSize', String(size))
        next.delete('page')
      }, false)
    },

    setSort(sort: ListSort | null) {
      update((next) => {
        if (sort) {
          next.set('sort', sort.key)
          next.set('order', sort.direction)
        } else {
          next.delete('sort')
          next.delete('order')
        }
        next.delete('page')
      }, false)
    },

    /** 點欄位標題：同一欄在升冪／降冪間切換，換欄從升冪開始 */
    toggleSort(key: string) {
      const direction = params.sort?.key === key && params.sort.direction === 'asc' ? 'desc' : 'asc'
      update((next) => {
        next.set('sort', key)
        next.set('order', direction)
        next.delete('page')
      }, false)
    },
  }
}
