import type { ApiSchemas, paths } from '@nantiangong/contracts'
import { apiClient } from '../../../lib/api/client'
import { unwrap, unwrapEmpty } from '../../../lib/api/result'

/*
 * accounts 領域的 API 呼叫（型別來自 @nantiangong/contracts）。
 * 失敗一律丟 ApiError／NetworkError，由呼叫端顯示；不在這裡吞錯。
 */

export type AdminUser = ApiSchemas['AdminUserDto']
export type AdminUserInvitation = ApiSchemas['AdminUserInvitationDto']
export type AdminStatus = ApiSchemas['AdminStatus']
export type MailDeliveryStatus = ApiSchemas['MailDeliveryStatus']
export type AdminUserListQuery = NonNullable<paths['/api/v1/admin/users']['get']['parameters']['query']>
export type InviteAdminUserBody = ApiSchemas['InviteAdminUserDto']
export type UpdateAdminUserBody = ApiSchemas['UpdateAdminUserDto']
export type LoginBody = ApiSchemas['LoginDto']
export type LoginResult = ApiSchemas['LoginResultDto']
export type ChangePasswordBody = ApiSchemas['ChangePasswordDto']
export type UpdateProfileBody = ApiSchemas['UpdateProfileDto']

export interface AdminUserList {
  items: AdminUser[]
  total: number
  page: number
  pageSize: number
}

export async function fetchAdminUsers(query: AdminUserListQuery, signal?: AbortSignal): Promise<AdminUserList> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/users', { params: { query }, signal }))
  return { items: body.data, total: body.meta.total, page: body.meta.page, pageSize: body.meta.pageSize }
}

export async function inviteAdminUser(payload: InviteAdminUserBody): Promise<AdminUser> {
  return (await unwrap(apiClient.POST('/api/v1/admin/users', { body: payload }))).data
}

export async function updateAdminUser(id: string, payload: UpdateAdminUserBody): Promise<AdminUser> {
  return (await unwrap(apiClient.PATCH('/api/v1/admin/users/{id}', { params: { path: { id } }, body: payload }))).data
}

export async function resendInvite(id: string): Promise<AdminUser> {
  return (await unwrap(apiClient.POST('/api/v1/admin/users/{id}/resend-invite', { params: { path: { id } } }))).data
}

export async function revokeSessions(id: string): Promise<void> {
  await unwrapEmpty(apiClient.POST('/api/v1/admin/users/{id}/revoke-sessions', { params: { path: { id } } }))
}

export async function login(payload: LoginBody): Promise<LoginResult> {
  return (await unwrap(apiClient.POST('/api/v1/auth/login', { body: payload }))).data
}

/** 回傳伺服器的中性訊息（不論帳號是否存在都相同） */
export async function requestPasswordReset(email: string): Promise<string> {
  return (await unwrap(apiClient.POST('/api/v1/auth/forgot-password', { body: { email } }))).data.message
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  await unwrapEmpty(apiClient.POST('/api/v1/auth/reset-password', { body: { token, newPassword } }))
}

export async function acceptInvite(token: string, newPassword: string): Promise<void> {
  await unwrapEmpty(apiClient.POST('/api/v1/auth/accept-invite', { body: { token, newPassword } }))
}

export async function changePassword(payload: ChangePasswordBody): Promise<void> {
  await unwrapEmpty(apiClient.POST('/api/v1/auth/change-password', { body: payload }))
}

export async function updateProfile(payload: UpdateProfileBody): Promise<ApiSchemas['AuthUserDto']> {
  return (await unwrap(apiClient.PATCH('/api/v1/auth/me', { body: payload }))).data
}
