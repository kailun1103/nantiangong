/*
 * 列表的篩選、頁碼、排序都寫在網址查詢字串，重新整理或從詳細頁返回都能保留。
 * 預設值不寫進網址，網址保持簡短：?status=PENDING&page=2&pageSize=50&sort=createdAt&order=desc
 */

export const PAGE_SIZES = [20, 50, 100] as const
export type PageSize = (typeof PAGE_SIZES)[number]
export const DEFAULT_PAGE_SIZE: PageSize = 20

export type SortDirection = 'asc' | 'desc'

export interface ListSort {
  key: string
  direction: SortDirection
}

export interface ListParamsConfig<F extends string> {
  /**
   * 篩選參數與預設值，例如 { status: '', q: '' }；沒有篩選時傳 {}。
   * 只有列在這裡的查詢參數會被當成篩選。
   */
  filters: Record<F, string>
  /** 允許的排序鍵；網址中不在清單內的排序會被忽略 */
  sortKeys?: readonly string[]
  defaultSort?: ListSort
}

export interface ListParams<F extends string> {
  page: number
  pageSize: PageSize
  sort: ListSort | null
  filters: Record<F, string>
}

export function isPageSize(value: number): value is PageSize {
  return PAGE_SIZES.some((size) => size === value)
}

function readPositiveInt(raw: string | null): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined
  const value = Number(raw)
  return value >= 1 ? value : undefined
}

export function parseListParams<F extends string>(search: URLSearchParams, config: ListParamsConfig<F>): ListParams<F> {
  const page = readPositiveInt(search.get('page')) ?? 1
  const rawSize = readPositiveInt(search.get('pageSize'))
  const pageSize = rawSize !== undefined && isPageSize(rawSize) ? rawSize : DEFAULT_PAGE_SIZE

  let sort = config.defaultSort ?? null
  const sortKey = search.get('sort')
  if (sortKey && (config.sortKeys ?? []).includes(sortKey)) {
    sort = { key: sortKey, direction: search.get('order') === 'desc' ? 'desc' : 'asc' }
  }

  const filters: Record<F, string> = { ...config.filters }
  for (const name in filters) {
    const value = search.get(name)
    if (value !== null) filters[name] = value.trim()
  }
  return { page, pageSize, sort, filters }
}

/** 篩選是否與預設值不同（用於顯示「篩選無結果」與「清除篩選」） */
export function hasActiveFilters<F extends string>(params: ListParams<F>, config: ListParamsConfig<F>): boolean {
  for (const name in params.filters) {
    if (params.filters[name] !== config.filters[name]) return true
  }
  return false
}

/** 分頁按鈕清單：第一頁、最後一頁與目前頁前後各一頁，中間以 gap（省略號）表示 */
export function pageWindow(page: number, totalPages: number): Array<number | 'gap'> {
  const pages = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b)
  const result: Array<number | 'gap'> = []
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1] > 1) result.push('gap')
    result.push(p)
  })
  return result
}

/** 轉成 API 查詢參數；空字串篩選不送出 */
export function toListQuery<F extends string>(params: ListParams<F>): Record<string, string | number> {
  const query: Record<string, string | number> = { page: params.page, pageSize: params.pageSize }
  if (params.sort) {
    query.sort = params.sort.key
    query.order = params.sort.direction
  }
  for (const [name, value] of Object.entries<string>(params.filters)) {
    if (value) query[name] = value
  }
  return query
}
