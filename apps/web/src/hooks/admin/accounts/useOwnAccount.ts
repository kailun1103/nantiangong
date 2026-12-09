import { useMutation, useQueryClient } from '@tanstack/react-query'
import { authKeys } from '../../../lib/query/keys'
import { useEndSession } from '../useLogout'
import { changePassword, updateProfile, type ChangePasswordBody } from './api'

/** 本人修改顯示名稱：成功後直接更新目前帳號快取，外框的名稱同步變更 */
export function useUpdateProfile() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: updateProfile,
    onSuccess: (me) => {
      queryClient.setQueryData(authKeys.me, me)
    },
  })
}

/** 本人變更密碼：伺服器已撤銷所有登入（含目前這個），成功後清除快取並回登入頁 */
export function useChangePassword() {
  const endSession = useEndSession()
  return useMutation({
    mutationFn: (payload: ChangePasswordBody) => changePassword(payload),
    onSuccess: () => endSession('password-changed'),
  })
}
