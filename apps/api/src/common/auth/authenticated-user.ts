import type { AdminRole } from '../../generated/prisma/enums'

// AuthGuard 驗證後放在 request.user 的目前登入者；以 @CurrentUser() 取得
export interface AuthenticatedUser {
  id: string
  email: string
  displayName: string
  role: AdminRole
}
