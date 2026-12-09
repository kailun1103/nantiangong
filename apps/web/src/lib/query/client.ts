import { MutationCache, QueryCache, QueryClient, type Query } from '@tanstack/react-query'
import { ApiError, isUnauthenticated } from '../api/errors'
import { notifySessionEnded } from '../api/session'
import { authKeys } from './keys'

/*
 * TanStack Query 設定：
 * - 4xx 是請求本身的問題（權限、驗證、找不到），重試也不會成功；5xx 與網路錯誤最多重試兩次。
 * - 任何私人請求收到 401：清除全部快取並通知登入失效，避免下一位使用者看到上一位的資料。
 *   唯一例外是「目前帳號」查詢第一次就 401，代表本來就沒登入，由登入閘門導向登入頁。
 */

const MAX_RETRIES = 2

function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
  return failureCount < MAX_RETRIES
}

function isInitialMeCheck(query: Query<unknown, unknown, unknown>): boolean {
  const [scope, name] = query.queryKey
  return scope === authKeys.me[0] && name === authKeys.me[1] && query.state.data === undefined
}

export function createQueryClient(): QueryClient {
  const handleUnauthorized = () => {
    notifySessionEnded('expired')
    // 延到目前的錯誤分派結束後再清除，避免在 Query 內部回呼中移除它自己
    queueMicrotask(() => queryClient.clear())
  }

  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (isUnauthenticated(error) && !isInitialMeCheck(query)) handleUnauthorized()
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        if (isUnauthenticated(error)) handleUnauthorized()
      },
    }),
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        staleTime: 30_000,
      },
      mutations: {
        retry: false,
      },
    },
  })
  return queryClient
}
