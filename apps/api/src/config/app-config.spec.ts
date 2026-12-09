import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ConfigValidationError, parseAppConfig } from './app-config'

const REPO_ROOT = resolve('/', 'repo')

const VALID_ENV: Record<string, string> = {
  NODE_ENV: 'development',
  APP_ORIGIN: 'http://localhost:5173',
  WEB_PORT: '5173',
  API_PORT: '3000',
  INTERNAL_API_ORIGIN: 'http://127.0.0.1:3000',
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:55432/nantiangong',
  TEST_DATABASE_URL: 'postgresql://u:p@127.0.0.1:55433/nantiangong_test',
  SESSION_SECRET: 'x'.repeat(40),
  SESSION_COOKIE_SECURE: 'false',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  SMTP_USER: '',
  SMTP_PASSWORD: '',
  MAIL_FROM: '南天宮網站 <no-reply@nantiangong.local>',
  MEDIA_ROOT: 'storage/media',
  BACKUP_ROOT: 'storage/backups',
  MEDIA_MAX_UPLOAD_BYTES: '78643200',
  MEDIA_MAX_PIXELS: '150000000',
  MEDIA_PROCESS_CONCURRENCY: '2',
  SWAGGER_ENABLED: 'true',
}

function captureIssues(env: Record<string, string | undefined>): readonly string[] {
  try {
    parseAppConfig(env, REPO_ROOT)
  } catch (error) {
    if (error instanceof ConfigValidationError) return error.issues
    throw error
  }
  throw new Error('預期設定驗證失敗')
}

describe('parseAppConfig', () => {
  it('解析完整設定並轉成正確型別', () => {
    const config = parseAppConfig(VALID_ENV, REPO_ROOT)
    expect(config.http).toEqual({
      host: '127.0.0.1',
      port: 3000,
      appOrigin: 'http://localhost:5173',
      internalApiOrigin: 'http://127.0.0.1:3000',
      webPort: 5173,
    })
    expect(config.session.cookieSecure).toBe(false)
    expect(config.smtp.user).toBeUndefined()
    expect(config.swaggerEnabled).toBe(true)
    expect(config.media.maxUploadBytes).toBe(78_643_200)
    expect(config.rateLimit.login).toEqual({ limit: 10, ttlMs: 300_000 })
  })

  it('MEDIA_ROOT／BACKUP_ROOT 以專案根目錄解析，不受 cwd 影響', () => {
    const config = parseAppConfig(VALID_ENV, REPO_ROOT)
    expect(config.storage.mediaRoot).toBe(resolve(REPO_ROOT, 'storage', 'media'))
    expect(config.storage.backupRoot).toBe(resolve(REPO_ROOT, 'storage', 'backups'))
  })

  it('一次列出所有錯誤', () => {
    const issues = captureIssues({
      ...VALID_ENV,
      DATABASE_URL: undefined,
      SESSION_SECRET: 'short',
      SESSION_COOKIE_SECURE: 'yes',
      API_PORT: '70000',
      APP_ORIGIN: 'http://localhost:5173/admin',
    })
    expect(issues).toEqual(
      expect.arrayContaining([
        'DATABASE_URL：必填',
        'SESSION_SECRET：長度至少 32 字元',
        expect.stringContaining('SESSION_COOKIE_SECURE'),
        expect.stringContaining('API_PORT'),
        expect.stringContaining('APP_ORIGIN'),
      ]),
    )
  })

  it('正式環境拒絕範例 SESSION_SECRET', () => {
    const issues = captureIssues({
      ...VALID_ENV,
      NODE_ENV: 'production',
      SESSION_SECRET: 'replace-with-a-long-random-string-at-least-32-chars',
    })
    expect(issues).toContain('SESSION_SECRET：正式環境不可使用 .env.example 的範例值')
  })

  it('Secure Cookie 與 APP_ORIGIN 的協定必須一致', () => {
    expect(captureIssues({ ...VALID_ENV, SESSION_COOKIE_SECURE: 'true' })).toContain(
      'SESSION_COOKIE_SECURE：APP_ORIGIN 為 http 時必須是 false，否則瀏覽器收不到登入 Cookie',
    )
    expect(
      captureIssues({ ...VALID_ENV, NODE_ENV: 'production', APP_ORIGIN: 'https://example.com', SESSION_COOKIE_SECURE: 'false' }),
    ).toContain('SESSION_COOKIE_SECURE：正式環境的 APP_ORIGIN 為 https 時必須是 true')
    // 開發環境可暫時用 https 網址搭配非 Secure Cookie；本機正式模式（http）維持 false
    expect(parseAppConfig({ ...VALID_ENV, APP_ORIGIN: 'https://example.com' }, REPO_ROOT).session.cookieSecure).toBe(false)
    expect(parseAppConfig({ ...VALID_ENV, NODE_ENV: 'production' }, REPO_ROOT).isProduction).toBe(true)
    expect(
      parseAppConfig({ ...VALID_ENV, APP_ORIGIN: 'https://example.com', SESSION_COOKIE_SECURE: 'true' }, REPO_ROOT).session.cookieSecure,
    ).toBe(true)
  })

  it('正式環境一律關閉 Swagger，不論 SWAGGER_ENABLED', () => {
    expect(parseAppConfig({ ...VALID_ENV, NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }, REPO_ROOT).swaggerEnabled).toBe(false)
    expect(parseAppConfig({ ...VALID_ENV, NODE_ENV: 'development', SWAGGER_ENABLED: 'true' }, REPO_ROOT).swaggerEnabled).toBe(true)
    expect(parseAppConfig({ ...VALID_ENV, NODE_ENV: 'development', SWAGGER_ENABLED: 'false' }, REPO_ROOT).swaggerEnabled).toBe(false)
  })

  it('SMTP 帳密必須成對', () => {
    expect(captureIssues({ ...VALID_ENV, SMTP_USER: 'user' })).toContain(
      'SMTP_USER／SMTP_PASSWORD：必須同時設定或同時留空',
    )
  })

  it('測試庫不可與開發庫相同', () => {
    expect(captureIssues({ ...VALID_ENV, TEST_DATABASE_URL: VALID_ENV.DATABASE_URL })).toContain(
      'TEST_DATABASE_URL：不可與 DATABASE_URL 相同',
    )
  })

  it('錯誤訊息不包含連線字串內容', () => {
    const issues = captureIssues({ ...VALID_ENV, DATABASE_URL: 'mysql://user:secret@host/db' })
    expect(issues.join('\n')).not.toContain('secret')
  })
})
