/** 服務代表字的字級：方塊以一個字設計，兩個字（例如「麟鳳」）時改用較小的字級，才不會碰到邊 */
export function markSize(mark: string, single: string, double: string): string {
  return Array.from(mark).length > 1 ? double : single
}
