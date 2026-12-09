import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { ApiError, getErrorMessage, isUnauthenticated } from '../../lib/api/errors'
import { onSessionEnded, type SessionEndReason } from '../../lib/api/session'
import { buildLoginPath, type CurrentAdmin } from '../../lib/auth'
import { useMe } from '../../hooks/admin/useMe'
import { CurrentAdminContext } from '../../hooks/admin/useCurrentAdmin'
import LoadingState from './ui/LoadingState'
import SessionExpired from './ui/SessionExpired'
import StatePanel from './ui/StatePanel'

interface Props {
  children: (admin: CurrentAdmin) => ReactNode
}

/**
 * 後台登入閘門：
 * - GET /api/v1/auth/me 確認登入；未登入（401）導向 /admin/login?next=<原路徑>；
 * - 已登入後任何私人請求收到 401（QueryClient 通知）→ 快取已清除，顯示「登入已過期」並導向登入頁；
 * - 主動登出時停止查詢，由登出流程導向登入頁；
 * - 伺服器端不知道登入狀態，SSR 輸出載入畫面，由瀏覽器確認後再顯示內容。
 */
export default function RequireAdmin({ children }: Props) {
  const location = useLocation()
  const navigate = useNavigate()
  const [ended, setEnded] = useState<SessionEndReason | null>(null)
  // 登入結束後不再查詢目前帳號，避免清除快取後立刻重查又被當成「未登入」
  const me = useMe({ enabled: ended === null })
  const currentPath = `${location.pathname}${location.search}${location.hash}`

  useEffect(
    () =>
      onSessionEnded((reason) => {
        setEnded(reason)
        if (reason === 'expired') void navigate(buildLoginPath(currentPath, 'expired'), { replace: true })
      }),
    [navigate, currentPath],
  )

  if (ended === 'logout') return <LoadingState label="正在登出…" className="min-h-dvh" />

  if (ended === 'expired') {
    return (
      <div className="wrap py-16">
        <SessionExpired />
      </div>
    )
  }

  if (me.data) {
    return <CurrentAdminContext.Provider value={me.data}>{children(me.data)}</CurrentAdminContext.Provider>
  }

  if (me.error) {
    if (isUnauthenticated(me.error)) return <Navigate to={buildLoginPath(currentPath)} replace />
    const requestId = me.error instanceof ApiError ? me.error.requestId : undefined
    return (
      <div className="wrap py-16">
        <StatePanel
          role="alert"
          tone="danger"
          icon={<AlertTriangle size={28} />}
          title="無法確認登入狀態"
          actions={
            <button type="button" onClick={() => void me.refetch()} className="btn btn-primary btn-sm">
              <RefreshCw size={16} aria-hidden="true" />
              重試
            </button>
          }
        >
          <p>{getErrorMessage(me.error)}</p>
          {requestId && <p className="mt-1 text-sm text-ink-muted">錯誤代碼：{requestId}</p>}
        </StatePanel>
      </div>
    )
  }

  return <LoadingState label="正在確認登入狀態…" className="min-h-dvh" />
}
