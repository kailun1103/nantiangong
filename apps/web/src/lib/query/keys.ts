/*
 * 共用的 Query key。各後台領域的 key 放在各自的 hooks/admin/<領域>/ 內，
 * 第一段用領域名稱（例如 ['appointments', ...]），避免互相衝突。
 */
export const authKeys = {
  me: ['auth', 'me'] as const,
}
