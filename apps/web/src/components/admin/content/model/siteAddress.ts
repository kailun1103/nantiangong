import type { SiteAddress, SiteSettingsPayload } from './payloads'

/*
 * 網站資訊的地址與地圖查詢文字。
 * 後端以 mapQuery（未填時用完整地址）產生地圖嵌入與導航連結，所以只改地址、不改 mapQuery 時，
 * 地圖仍會指向舊地址；這裡讓「與地址相同的 mapQuery」跟著地址更新，自訂過的則提醒使用者確認。
 */

/** 地圖預設搜尋的地址：縣市區＋路街門牌（不含樓層） */
export function addressQueryOf(address: SiteAddress): string {
  return `${address.line1}${address.line2}`.trim()
}

/** 修改地址；地圖查詢文字原本與地址一致（跟著地址）時一起更新，自訂過的查詢文字不動 */
export function withAddressPatch(payload: SiteSettingsPayload, patch: Partial<SiteAddress>): SiteSettingsPayload {
  const address = { ...payload.address, ...patch }
  const query = payload.mapQuery.trim()
  const followsAddress = query !== '' && query === addressQueryOf(payload.address)
  return { ...payload, address, ...(followsAddress ? { mapQuery: addressQueryOf(address) } : {}) }
}

/** 自訂的地圖查詢文字沒有包含目前的路街門牌（地圖可能仍指向舊地址） */
export function mapQueryMismatch(payload: Pick<SiteSettingsPayload, 'mapQuery' | 'address'>): boolean {
  const query = payload.mapQuery.trim()
  const street = payload.address.line2.trim()
  return query !== '' && street !== '' && !query.includes(street)
}
