import type { AdminUserListQuery } from './api'

/*
 * accounts 領域的 Query key；第一段固定為 'accounts'。
 * 帳號變更後以 accountsKeys.users 前綴讓列表與單筆一起更新。
 */
export const accountsKeys = {
  all: ['accounts'] as const,
  users: ['accounts', 'users'] as const,
  userList: (query: AdminUserListQuery) => ['accounts', 'users', 'list', query] as const,
}
