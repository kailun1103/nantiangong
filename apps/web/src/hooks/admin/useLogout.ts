import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { apiClient, resetCsrfToken } from '../../lib/api/client'
import { isUnauthenticated } from '../../lib/api/errors'
import { unwrapEmpty } from '../../lib/api/result'
import { notifySessionEnded } from '../../lib/api/session'
import { buildLoginPath, LOGIN_PATH, type LoginReason } from '../../lib/auth'

/**
 * 結束登入後的共同收尾：重設 CSRF token → 通知登入閘門停止查詢 → 清除全部 Query 快取 → 回登入頁。
 * 先通知閘門，清除快取後才不會重查目前帳號並把登入頁網址帶上 next。
 */
export function useEndSession() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return async (reason?: LoginReason) => {
    resetCsrfToken()
    notifySessionEnded('logout')
    queryClient.clear()
    await navigate(reason ? buildLoginPath(undefined, reason) : LOGIN_PATH, { replace: true })
  }
}

/**
 * 登出：POST /api/v1/auth/logout 後回登入頁。
 * session 早已失效（401）也視為已登出；其他失敗保留在原頁，由呼叫端顯示錯誤，不假裝成功。
 */
export function useLogout() {
  const endSession = useEndSession()

  return useMutation({
    mutationFn: async () => {
      try {
        await unwrapEmpty(apiClient.POST('/api/v1/auth/logout'))
      } catch (error) {
        if (!isUnauthenticated(error)) throw error
      }
    },
    onSuccess: () => endSession(),
  })
}

/** 登出所有裝置（POST /api/v1/auth/logout-all）：其他裝置的登入立即失效，本裝置也回登入頁 */
export function useLogoutAll() {
  const endSession = useEndSession()

  return useMutation({
    mutationFn: () => unwrapEmpty(apiClient.POST('/api/v1/auth/logout-all')),
    onSuccess: () => endSession(),
  })
}
