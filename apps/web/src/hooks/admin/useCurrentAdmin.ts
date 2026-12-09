import { createContext, useContext } from 'react'
import type { CurrentAdmin } from '../../lib/auth'

/** 由登入閘門（RequireAdmin）提供；閘門內的頁面一定拿得到目前帳號 */
export const CurrentAdminContext = createContext<CurrentAdmin | null>(null)

export function useCurrentAdmin(): CurrentAdmin {
  const admin = useContext(CurrentAdminContext)
  if (!admin) throw new Error('useCurrentAdmin 只能在後台登入閘門（RequireAdmin）內使用')
  return admin
}
