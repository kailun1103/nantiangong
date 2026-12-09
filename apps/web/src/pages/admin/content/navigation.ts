/* 列表 ↔ 詳細頁之間帶著列表的查詢字串，返回時保留篩選、頁碼與排序 */

export interface ListNavigationState {
  listSearch: string
}

export function readListSearch(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'listSearch' in state && typeof state.listSearch === 'string') {
    return state.listSearch.startsWith('?') ? state.listSearch : ''
  }
  return ''
}
