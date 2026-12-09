/** API 單筆回應：{ data } */
export interface DataResponse<T> {
  data: T
}

/** API 列表分頁資訊 */
export interface ListMeta {
  page: number
  pageSize: number
  total: number
}

/** API 列表回應：{ data, meta: { page, pageSize, total } } */
export interface ListResponse<T> {
  data: T[]
  meta: ListMeta
}
