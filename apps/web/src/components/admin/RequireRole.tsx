import type { ReactNode } from 'react'
import { ROLE_LABELS, type AdminRole } from '../../lib/auth'
import { useCurrentAdmin } from '../../hooks/admin/useCurrentAdmin'
import ForbiddenState from './ui/ForbiddenState'

interface Props {
  /** 允許的角色 */
  roles: readonly AdminRole[]
  children: ReactNode
}

/**
 * 角色限制：不符時顯示明確的無權限畫面（不是空白頁或導走）。
 * 只是畫面層的保護，API 仍會再檢查並回 403。
 */
export default function RequireRole({ roles, children }: Props) {
  const admin = useCurrentAdmin()
  if (roles.includes(admin.role)) return children
  const allowed = roles.map((role) => ROLE_LABELS[role]).join('、')
  return (
    <ForbiddenState
      headingLevel="h1"
      message={`這個頁面限${allowed}使用，您的帳號目前是「${ROLE_LABELS[admin.role]}」。如需使用，請其他管理員在「管理員帳號」頁把您的帳號改為管理員。`}
    />
  )
}
