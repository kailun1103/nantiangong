/*
 * 已併入其他服務的舊網址（分享過的連結、搜尋結果）。
 * 舊服務下架後，由服務頁的 loader 轉到新頁；舊服務仍在官網上時照常顯示。
 */
const MOVED_SERVICES: ReadonlyMap<string, string> = new Map([
  ['fenghuang-guiren', 'qilin-fenghuang'],
  ['qilin-wenchang', 'qilin-fenghuang'],
])

export function movedServiceSlug(slug: string): string | undefined {
  return MOVED_SERVICES.get(slug)
}
