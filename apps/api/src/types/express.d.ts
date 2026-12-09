import type { AuthenticatedUser } from '../common/auth/authenticated-user'

// Express Request 與 express-session 的型別擴充
declare global {
  namespace Express {
    interface Request {
      // requestIdMiddleware 設定；回應標頭 X-Request-Id 相同
      requestId?: string
      // AuthGuard 驗證通過後設定
      user?: AuthenticatedUser
    }
  }
}

declare module 'express-session' {
  interface SessionData {
    // 登入者；未登入的 session 只有 csrfToken
    userId: string
    // 登入當下的 admin_users.auth_version；不一致代表已被撤銷
    authVersion: number
    // 絕對到期時間（epoch ms），不因活動延長
    absoluteExpiresAt: number
    // 綁定此 session 的 CSRF token
    csrfToken: string
  }
}

export {}
