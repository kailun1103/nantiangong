// 統一回應外殼：單筆 { data }、列表 { data, meta: { page, pageSize, total } }
export interface DataResponse<T> {
  data: T
}

export interface PaginationMeta {
  page: number
  pageSize: number
  total: number
}

export interface PaginatedResponse<T> {
  data: T[]
  meta: PaginationMeta
}

// 用法：return ok(dto)
export function ok<T>(data: T): DataResponse<T> {
  return { data }
}

// 用法：return paginated(items, { page: query.page, pageSize: query.pageSize, total })
export function paginated<T>(data: T[], meta: PaginationMeta): PaginatedResponse<T> {
  return { data, meta: { page: meta.page, pageSize: meta.pageSize, total: meta.total } }
}
