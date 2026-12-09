import { Link, useLocation } from 'react-router'
import { LogIn } from 'lucide-react'
import { buildLoginPath } from '../../../lib/auth'
import StatePanel from './StatePanel'

/** 登入已過期（401）：提示重新登入，登入後回到目前頁面 */
export default function SessionExpired() {
  const location = useLocation()
  const loginTo = buildLoginPath(`${location.pathname}${location.search}`, 'expired')

  return (
    <StatePanel
      role="alert"
      icon={<LogIn size={28} />}
      title="登入已過期"
      actions={
        <Link to={loginTo} className="btn btn-primary btn-sm">
          重新登入
        </Link>
      }
    >
      <p>為保護資料安全，請重新登入後繼續。尚未儲存的內容可能需要重新輸入。</p>
    </StatePanel>
  )
}
