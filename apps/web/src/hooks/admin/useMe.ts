import { useQuery } from '@tanstack/react-query'
import { apiClient } from '../../lib/api/client'
import { unwrap } from '../../lib/api/result'
import type { CurrentAdmin } from '../../lib/auth'
import { authKeys } from '../../lib/query/keys'

export async function fetchCurrentAdmin(signal?: AbortSignal): Promise<CurrentAdmin> {
  const body = await unwrap(apiClient.GET('/api/v1/auth/me', { signal }))
  return body.data
}

/**
 * 目前登入的帳號（GET /api/v1/auth/me）。
 * 未登入時以 ApiError(401, UNAUTHENTICATED) 失敗，由登入閘門導向登入頁。
 */
export function useMe(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: authKeys.me,
    queryFn: ({ signal }) => fetchCurrentAdmin(signal),
    staleTime: 60_000,
    enabled: options.enabled ?? true,
  })
}
