import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isApiError } from '../../../lib/api/errors'
import { authKeys } from '../../../lib/query/keys'
import {
  fetchAdminUsers,
  inviteAdminUser,
  resendInvite,
  revokeSessions,
  updateAdminUser,
  type AdminUserListQuery,
  type UpdateAdminUserBody,
} from './api'
import { accountsKeys } from './keys'

/** 帳號列表；換頁或改篩選時保留上一頁資料 */
export function useAdminUserList(query: AdminUserListQuery) {
  return useQuery({
    queryKey: accountsKeys.userList(query),
    queryFn: ({ signal }) => fetchAdminUsers(query, signal),
    placeholderData: keepPreviousData,
  })
}

/**
 * 寄信失敗（502 MAIL_DELIVERY_FAILED）時帳號資料已儲存（邀請中、寄送失敗），
 * 也要重新取得列表，讓「寄送失敗」與重送按鈕出現。
 */
function isMailFailure(error: unknown): boolean {
  return isApiError(error) && error.code === 'MAIL_DELIVERY_FAILED'
}

export function useInviteAdminUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: inviteAdminUser,
    onSettled: async (_data, error) => {
      if (error === null || isMailFailure(error)) await queryClient.invalidateQueries({ queryKey: accountsKeys.users })
    },
  })
}

export function useResendInvite() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: resendInvite,
    onSettled: () => queryClient.invalidateQueries({ queryKey: accountsKeys.users }),
  })
}

export function useUpdateAdminUser() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateAdminUserBody }) => updateAdminUser(id, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: accountsKeys.users }),
        // 改的可能是自己的顯示名稱
        queryClient.invalidateQueries({ queryKey: authKeys.me }),
      ])
    },
  })
}

export function useRevokeSessions() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: revokeSessions,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: accountsKeys.users }),
  })
}
