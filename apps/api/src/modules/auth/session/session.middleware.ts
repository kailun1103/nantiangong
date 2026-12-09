import type { NextFunction, Request, RequestHandler, Response } from 'express'
import session from 'express-session'
import type { AppConfig } from '../../../config/app-config'
import { SESSION_ABSOLUTE_TTL_MS, SESSION_COOKIE_NAME } from '../auth.constants'

interface SessionCookieOptions {
  httpOnly: boolean
  sameSite: 'lax'
  secure: boolean
  path: string
}

// 設定與清除 Cookie 共用的屬性；清除時屬性需一致瀏覽器才會刪除
export function sessionCookieOptions(config: AppConfig): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.session.cookieSecure,
    path: '/',
  }
}

// express-session：Cookie ntg.sid、HttpOnly、SameSite=Lax；只在 session 有內容時才建立（saveUninitialized: false）
export function createSessionMiddleware(store: session.Store, config: AppConfig): RequestHandler {
  return session({
    name: SESSION_COOKIE_NAME,
    secret: config.session.secret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: false,
    unset: 'destroy',
    cookie: { ...sessionCookieOptions(config), maxAge: SESSION_ABSOLUTE_TTL_MS },
  })
}

// 絕對期限：express-session 會在每次請求把到期時間往後延（touch），
// 這裡改以登入時記錄的 absoluteExpiresAt 為準：過期就銷毀，未過期則把 Cookie／store 的到期時間固定在該時刻
export function createSessionExpiryMiddleware(config: AppConfig): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const current = req.session
    const expiresAt = current?.absoluteExpiresAt
    if (current === undefined || expiresAt === undefined) {
      next()
      return
    }
    if (Date.now() >= expiresAt) {
      destroySession(req, res, config).then(() => next(), next)
      return
    }
    current.cookie.expires = new Date(expiresAt)
    next()
  }
}

// 登入時更換 session ID，避免 session fixation
export function regenerateSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error: unknown) => (error ? reject(toError(error)) : resolve()))
  })
}

export function saveSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save((error: unknown) => (error ? reject(toError(error)) : resolve()))
  })
}

// 銷毀 session 並要求瀏覽器刪除 Cookie
export function destroySession(req: Request, res: Response, config: AppConfig): Promise<void> {
  res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions(config))
  const current = req.session
  if (current === undefined) return Promise.resolve()
  return new Promise((resolve, reject) => {
    current.destroy((error: unknown) => (error ? reject(toError(error)) : resolve()))
  })
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}
