import { Reflector } from '@nestjs/core'
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host'
import { Test } from '@nestjs/testing'
import { describe, expect, it, vi } from 'vitest'
import { Public, Roles, SkipCsrf } from '../../../common/auth/decorators'
import { AppConfig, parseAppConfig } from '../../../config/app-config'
import { PrismaService } from '../../../database/prisma.service'
import { CSRF_HEADER } from '../auth.constants'
import { AuthGuard } from './auth.guard'
import { CsrfGuard } from './csrf.guard'
import { RolesGuard } from './roles.guard'

// 全域 guard 的判斷規則。HTTP 層面的完整流程由 test/auth.int-spec.ts 驗證；
// 這裡補上透過 HTTP 不容易觸發的分支：非 HTTP 情境、guard 自己的逾時檢查、無法解析的 Referer、缺少登入者

const APP_ORIGIN = 'http://localhost:5173'

const config = parseAppConfig(
  {
    APP_ORIGIN,
    WEB_PORT: '5173',
    API_PORT: '3000',
    INTERNAL_API_ORIGIN: 'http://127.0.0.1:3000',
    DATABASE_URL: 'postgresql://u:p@127.0.0.1:55432/app',
    SESSION_SECRET: 's'.repeat(32),
    SESSION_COOKIE_SECURE: 'false',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '1025',
    SMTP_SECURE: 'false',
    MAIL_FROM: 'Test <no-reply@example.test>',
    MEDIA_ROOT: 'storage/media',
    BACKUP_ROOT: 'storage/backups',
    MEDIA_MAX_UPLOAD_BYTES: '1',
    MEDIA_MAX_PIXELS: '1',
    MEDIA_PROCESS_CONCURRENCY: '1',
  },
  '/repo',
)

class ProbeController {
  open(): void {}

  @Public()
  publicEndpoint(): void {}

  @SkipCsrf()
  skipCsrf(): void {}

  @Roles('SUPERVISOR')
  supervisorOnly(): void {}
}

interface FakeSession {
  userId?: string
  authVersion?: number
  absoluteExpiresAt?: number
  csrfToken?: string
  destroy?: (callback: (error?: unknown) => void) => void
}

interface FakeRequest {
  method: string
  headers: Record<string, string>
  session?: FakeSession
  user?: { id: string; email: string; displayName: string; role: 'ADMIN' | 'SUPERVISOR' }
  get: (name: string) => string | undefined
}

function fakeRequest(options: Partial<Omit<FakeRequest, 'get'>> = {}): FakeRequest {
  const headers = Object.fromEntries(Object.entries(options.headers ?? {}).map(([key, value]) => [key.toLowerCase(), value]))
  return {
    method: options.method ?? 'POST',
    headers,
    session: options.session,
    user: options.user,
    get: (name: string) => headers[name.toLowerCase()],
  }
}

function fakeResponse(): { clearCookie: ReturnType<typeof vi.fn> } {
  return { clearCookie: vi.fn() }
}

function httpContext(
  request: FakeRequest,
  handler: keyof ProbeController = 'open',
  response = fakeResponse(),
): ExecutionContextHost {
  return new ExecutionContextHost([request, response], ProbeController, ProbeController.prototype[handler])
}

describe('CsrfGuard', () => {
  const guard = new CsrfGuard(new Reflector(), config)
  const session = { csrfToken: 'token-123' }

  it('GET／HEAD／OPTIONS 不檢查', () => {
    for (const method of ['GET', 'head', 'OPTIONS']) {
      expect(guard.canActivate(httpContext(fakeRequest({ method })))).toBe(true)
    }
  })

  it('非 HTTP 情境（例如排程或 RPC）直接放行', () => {
    const context = httpContext(fakeRequest())
    context.setType('rpc')
    expect(guard.canActivate(context)).toBe(true)
  })

  it('同源 Origin 且 token 相符才通過', () => {
    const request = fakeRequest({ headers: { Origin: APP_ORIGIN, [CSRF_HEADER]: 'token-123' }, session })
    expect(guard.canActivate(httpContext(request))).toBe(true)
  })

  it('沒有 Origin 時改用 Referer 的來源判斷；Referer 無法解析或缺少都視為來源不符', () => {
    const ok = fakeRequest({ headers: { Referer: `${APP_ORIGIN}/admin/appointments?page=2`, [CSRF_HEADER]: 'token-123' }, session })
    expect(guard.canActivate(httpContext(ok))).toBe(true)

    const badReferers: Array<Record<string, string>> = [{ Referer: 'not a url' }, { Referer: 'http://evil.example/admin' }, {}]
    for (const headers of badReferers) {
      const request = fakeRequest({ headers: { ...headers, [CSRF_HEADER]: 'token-123' }, session })
      expect(() => guard.canActivate(httpContext(request))).toThrow(expect.objectContaining({ code: 'CSRF_INVALID' }))
    }
  })

  it('Origin 存在時以 Origin 為準，不會因為 Referer 同源而放行', () => {
    const request = fakeRequest({
      headers: { Origin: 'http://evil.example', Referer: `${APP_ORIGIN}/`, [CSRF_HEADER]: 'token-123' },
      session,
    })
    expect(() => guard.canActivate(httpContext(request))).toThrow(expect.objectContaining({ code: 'CSRF_INVALID' }))
  })

  it('token 缺少、錯誤或 session 沒有 token 時拒絕', () => {
    const cases = [
      fakeRequest({ headers: { Origin: APP_ORIGIN }, session }),
      fakeRequest({ headers: { Origin: APP_ORIGIN, [CSRF_HEADER]: 'token-124' }, session }),
      fakeRequest({ headers: { Origin: APP_ORIGIN, [CSRF_HEADER]: 'token-123' }, session: {} }),
      fakeRequest({ headers: { Origin: APP_ORIGIN, [CSRF_HEADER]: 'token-123' } }),
    ]
    for (const request of cases) {
      expect(() => guard.canActivate(httpContext(request))).toThrow(expect.objectContaining({ code: 'CSRF_INVALID' }))
    }
  })

  it('@SkipCsrf 只略過 token，仍要求同源', () => {
    expect(guard.canActivate(httpContext(fakeRequest({ headers: { Origin: APP_ORIGIN } }), 'skipCsrf'))).toBe(true)
    const crossSite = fakeRequest({ headers: { Origin: 'http://evil.example' } })
    expect(() => guard.canActivate(httpContext(crossSite, 'skipCsrf'))).toThrow(expect.objectContaining({ code: 'CSRF_INVALID' }))
  })
})

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector())
  const admin = { id: 'u1', email: 'a@example.test', displayName: '管理員', role: 'ADMIN' as const }
  const supervisor = { ...admin, role: 'SUPERVISOR' as const }

  it('沒有標示角色的端點任何登入者都可通過', () => {
    expect(guard.canActivate(httpContext(fakeRequest({ user: admin })))).toBe(true)
  })

  it('主管端點：主管通過、一般管理員 FORBIDDEN、沒有登入者 UNAUTHENTICATED', () => {
    expect(guard.canActivate(httpContext(fakeRequest({ user: supervisor }), 'supervisorOnly'))).toBe(true)
    expect(() => guard.canActivate(httpContext(fakeRequest({ user: admin }), 'supervisorOnly'))).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN' }),
    )
    expect(() => guard.canActivate(httpContext(fakeRequest(), 'supervisorOnly'))).toThrow(
      expect.objectContaining({ code: 'UNAUTHENTICATED' }),
    )
  })
})

describe('AuthGuard', () => {
  const activeUser = {
    id: 'user-1',
    emailNormalized: 'admin@example.test',
    displayName: '管理員',
    role: 'ADMIN',
    status: 'ACTIVE',
    authVersion: 3,
  }

  async function createGuard(user: unknown): Promise<{ guard: AuthGuard; findUnique: ReturnType<typeof vi.fn> }> {
    const findUnique = vi.fn().mockResolvedValue(user)
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthGuard,
        Reflector,
        { provide: PrismaService, useValue: { adminUser: { findUnique } } },
        { provide: AppConfig, useValue: config },
      ],
    }).compile()
    return { guard: moduleRef.get(AuthGuard), findUnique }
  }

  function session(overrides: Partial<FakeSession> = {}): FakeSession & { destroy: ReturnType<typeof vi.fn> } {
    return {
      userId: 'user-1',
      authVersion: 3,
      absoluteExpiresAt: Date.now() + 60_000,
      ...overrides,
      destroy: vi.fn((callback: (error?: unknown) => void) => callback()),
    }
  }

  it('@Public 端點與非 HTTP 情境不查帳號', async () => {
    const { guard, findUnique } = await createGuard(activeUser)
    await expect(guard.canActivate(httpContext(fakeRequest(), 'publicEndpoint'))).resolves.toBe(true)
    const rpc = httpContext(fakeRequest())
    rpc.setType('rpc')
    await expect(guard.canActivate(rpc)).resolves.toBe(true)
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('帳號啟用且 auth_version 一致時通過，並把登入者放到 request.user', async () => {
    const { guard } = await createGuard(activeUser)
    const request = fakeRequest({ session: session() })
    await expect(guard.canActivate(httpContext(request))).resolves.toBe(true)
    expect(request.user).toEqual({ id: 'user-1', email: 'admin@example.test', displayName: '管理員', role: 'ADMIN' })
  })

  it('session 缺少登入資訊時 UNAUTHENTICATED，且不查資料庫', async () => {
    const { guard, findUnique } = await createGuard(activeUser)
    for (const value of [undefined, session({ authVersion: undefined }), session({ absoluteExpiresAt: undefined })]) {
      await expect(guard.canActivate(httpContext(fakeRequest({ session: value })))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    }
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('超過絕對期限：銷毀 session、清除 Cookie 並回「登入已逾時」', async () => {
    const { guard, findUnique } = await createGuard(activeUser)
    const expired = session({ absoluteExpiresAt: Date.now() - 1 })
    const response = fakeResponse()
    await expect(guard.canActivate(httpContext(fakeRequest({ session: expired }), 'open', response))).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      message: '登入已逾時，請重新登入',
    })
    expect(expired.destroy).toHaveBeenCalledTimes(1)
    expect(response.clearCookie).toHaveBeenCalledTimes(1)
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('帳號不存在、非啟用或 auth_version 不同：銷毀 session 並回「登入已失效」', async () => {
    for (const user of [null, { ...activeUser, status: 'DISABLED' }, { ...activeUser, authVersion: 4 }]) {
      const { guard } = await createGuard(user)
      const current = session()
      const request = fakeRequest({ session: current })
      await expect(guard.canActivate(httpContext(request))).rejects.toMatchObject({
        code: 'UNAUTHENTICATED',
        message: '登入已失效，請重新登入',
      })
      expect(current.destroy).toHaveBeenCalledTimes(1)
      expect(request.user).toBeUndefined()
    }
  })
})
