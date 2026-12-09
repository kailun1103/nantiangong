import { findRepoRoot, resolveFromRepoRoot } from './repo-root'
import { loadRootEnvFile } from './env-file'

export type NodeEnv = 'development' | 'test' | 'production'

export interface RateLimitRule {
  limit: number
  ttlMs: number
}

export interface AppConfigValues {
  nodeEnv: NodeEnv
  http: {
    host: string
    port: number
    // 瀏覽器看到的對外網址；CSRF Origin 檢查、Email 連結使用
    appOrigin: string
    internalApiOrigin: string
    webPort: number
  }
  database: {
    url: string
    testUrl: string | undefined
  }
  session: {
    secret: string
    cookieSecure: boolean
  }
  smtp: {
    host: string
    port: number
    secure: boolean
    user: string | undefined
    password: string | undefined
    from: string
  }
  storage: {
    repoRoot: string
    // 已解析為絕對路徑
    mediaRoot: string
    backupRoot: string
  }
  media: {
    maxUploadBytes: number
    maxPixels: number
    processConcurrency: number
  }
  rateLimit: {
    login: RateLimitRule
    // 公開表單（預約、忘記密碼、接受邀請、重設密碼）
    public: RateLimitRule
  }
  swaggerEnabled: boolean
}

// 型別化的設定；以 Nest provider 注入：constructor(private readonly config: AppConfig)
export class AppConfig implements AppConfigValues {
  readonly nodeEnv: NodeEnv
  readonly http: AppConfigValues['http']
  readonly database: AppConfigValues['database']
  readonly session: AppConfigValues['session']
  readonly smtp: AppConfigValues['smtp']
  readonly storage: AppConfigValues['storage']
  readonly media: AppConfigValues['media']
  readonly rateLimit: AppConfigValues['rateLimit']
  readonly swaggerEnabled: boolean

  constructor(values: AppConfigValues) {
    this.nodeEnv = values.nodeEnv
    this.http = Object.freeze({ ...values.http })
    this.database = Object.freeze({ ...values.database })
    this.session = Object.freeze({ ...values.session })
    this.smtp = Object.freeze({ ...values.smtp })
    this.storage = Object.freeze({ ...values.storage })
    this.media = Object.freeze({ ...values.media })
    this.rateLimit = Object.freeze({
      login: Object.freeze({ ...values.rateLimit.login }),
      public: Object.freeze({ ...values.rateLimit.public }),
    })
    this.swaggerEnabled = values.swaggerEnabled
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production'
  }
}

export class ConfigValidationError extends Error {
  readonly issues: readonly string[]

  constructor(issues: readonly string[]) {
    super(`環境設定錯誤，請檢查根目錄 .env（範例見 .env.example）：\n${issues.map((issue) => `  - ${issue}`).join('\n')}`)
    this.name = 'ConfigValidationError'
    this.issues = issues
  }
}

// .env.example 內的 SESSION_SECRET 範例值；正式環境不得沿用
const EXAMPLE_SESSION_SECRET = 'replace-with-a-long-random-string-at-least-32-chars'

type RawEnv = Readonly<Record<string, string | undefined>>

// 讀取並驗證全部環境變數；任何錯誤會一次列出後拋出 ConfigValidationError
export function parseAppConfig(env: RawEnv, repoRoot: string = findRepoRoot()): AppConfig {
  const reader = new EnvReader(env)

  const nodeEnv = reader.oneOf('NODE_ENV', ['development', 'test', 'production'] as const, 'development')
  const appOrigin = reader.origin('APP_ORIGIN')
  const internalApiOrigin = reader.origin('INTERNAL_API_ORIGIN')
  const webPort = reader.port('WEB_PORT')
  const apiHost = reader.string('API_HOST', '127.0.0.1')
  const apiPort = reader.port('API_PORT')
  const databaseUrl = reader.postgresUrl('DATABASE_URL')
  const testDatabaseUrl = reader.optionalPostgresUrl('TEST_DATABASE_URL')
  const sessionSecret = reader.string('SESSION_SECRET')
  const sessionCookieSecure = reader.boolean('SESSION_COOKIE_SECURE')
  const smtpHost = reader.string('SMTP_HOST')
  const smtpPort = reader.port('SMTP_PORT')
  const smtpSecure = reader.boolean('SMTP_SECURE')
  const smtpUser = reader.optionalString('SMTP_USER')
  const smtpPassword = reader.optionalString('SMTP_PASSWORD')
  const mailFrom = reader.string('MAIL_FROM')
  const mediaRoot = reader.string('MEDIA_ROOT')
  const backupRoot = reader.string('BACKUP_ROOT')
  const maxUploadBytes = reader.positiveInt('MEDIA_MAX_UPLOAD_BYTES')
  const maxPixels = reader.positiveInt('MEDIA_MAX_PIXELS')
  const processConcurrency = reader.positiveInt('MEDIA_PROCESS_CONCURRENCY')
  const swaggerEnabled = reader.boolean('SWAGGER_ENABLED', false)
  const loginLimit = reader.positiveInt('RATE_LIMIT_LOGIN_LIMIT', 10)
  const loginTtlSeconds = reader.positiveInt('RATE_LIMIT_LOGIN_TTL_SECONDS', 300)
  const publicLimit = reader.positiveInt('RATE_LIMIT_PUBLIC_LIMIT', 20)
  const publicTtlSeconds = reader.positiveInt('RATE_LIMIT_PUBLIC_TTL_SECONDS', 600)

  if (sessionSecret !== undefined && sessionSecret.length < 32) {
    reader.addIssue('SESSION_SECRET：長度至少 32 字元')
  }
  if (nodeEnv === 'production' && sessionSecret === EXAMPLE_SESSION_SECRET) {
    reader.addIssue('SESSION_SECRET：正式環境不可使用 .env.example 的範例值')
  }
  // Secure Cookie 只會在 HTTPS 連線送出；設定與對外網址不一致時，登入看似成功但瀏覽器拿不到 Cookie
  if (sessionCookieSecure === true && appOrigin?.startsWith('http:')) {
    reader.addIssue('SESSION_COOKIE_SECURE：APP_ORIGIN 為 http 時必須是 false，否則瀏覽器收不到登入 Cookie')
  }
  if (nodeEnv === 'production' && sessionCookieSecure === false && appOrigin?.startsWith('https:')) {
    reader.addIssue('SESSION_COOKIE_SECURE：正式環境的 APP_ORIGIN 為 https 時必須是 true')
  }
  if ((smtpUser === undefined) !== (smtpPassword === undefined)) {
    reader.addIssue('SMTP_USER／SMTP_PASSWORD：必須同時設定或同時留空')
  }
  if (mailFrom !== undefined && !mailFrom.includes('@')) {
    reader.addIssue('MAIL_FROM：需包含寄件 email，例如「南天宮網站 <no-reply@example.com>」')
  }
  // 測試執行時 DATABASE_URL 會被換成測試庫，因此只在非測試環境檢查
  if (nodeEnv !== 'test' && databaseUrl !== undefined && databaseUrl === testDatabaseUrl) {
    reader.addIssue('TEST_DATABASE_URL：不可與 DATABASE_URL 相同')
  }

  reader.throwIfInvalid()

  // throwIfInvalid 之後必填值皆已存在；以 required() 收斂型別而不使用斷言
  return new AppConfig({
    nodeEnv,
    http: {
      host: required(apiHost),
      port: required(apiPort),
      appOrigin: required(appOrigin),
      internalApiOrigin: required(internalApiOrigin),
      webPort: required(webPort),
    },
    database: { url: required(databaseUrl), testUrl: testDatabaseUrl },
    session: { secret: required(sessionSecret), cookieSecure: required(sessionCookieSecure) },
    smtp: {
      host: required(smtpHost),
      port: required(smtpPort),
      secure: required(smtpSecure),
      user: smtpUser,
      password: smtpPassword,
      from: required(mailFrom),
    },
    storage: {
      repoRoot,
      mediaRoot: resolveFromRepoRoot(required(mediaRoot), repoRoot),
      backupRoot: resolveFromRepoRoot(required(backupRoot), repoRoot),
    },
    media: {
      maxUploadBytes: required(maxUploadBytes),
      maxPixels: required(maxPixels),
      processConcurrency: required(processConcurrency),
    },
    rateLimit: {
      login: { limit: required(loginLimit), ttlMs: required(loginTtlSeconds) * 1000 },
      public: { limit: required(publicLimit), ttlMs: required(publicTtlSeconds) * 1000 },
    },
    // 正式環境一律不開放 /api/docs，不論 SWAGGER_ENABLED 的值；契約檔由 contracts:generate 另行匯出
    swaggerEnabled: nodeEnv !== 'production' && required(swaggerEnabled),
  })
}

// 載入根目錄 .env 後解析 process.env；Nest provider 與 CLI 共用
export function loadAppConfig(overrides: RawEnv = {}): AppConfig {
  loadRootEnvFile()
  return parseAppConfig({ ...process.env, ...overrides })
}

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('設定值缺少，應已在驗證階段攔截')
  return value
}

class EnvReader {
  private readonly issues: string[] = []

  constructor(private readonly env: RawEnv) {}

  addIssue(issue: string): void {
    this.issues.push(issue)
  }

  throwIfInvalid(): void {
    if (this.issues.length > 0) throw new ConfigValidationError(this.issues)
  }

  private raw(name: string): string | undefined {
    const value = this.env[name]
    if (value === undefined) return undefined
    const trimmed = value.trim()
    return trimmed === '' ? undefined : trimmed
  }

  string(name: string, fallback?: string): string | undefined {
    const value = this.raw(name) ?? fallback
    if (value === undefined) this.addIssue(`${name}：必填`)
    return value
  }

  optionalString(name: string): string | undefined {
    return this.raw(name)
  }

  oneOf<const T extends string>(name: string, allowed: readonly T[], fallback: T): T {
    const value = this.raw(name)
    if (value === undefined) return fallback
    const match = allowed.find((candidate) => candidate === value)
    if (match === undefined) {
      this.addIssue(`${name}：必須是 ${allowed.join('、')} 之一，目前為「${value}」`)
      return fallback
    }
    return match
  }

  boolean(name: string, fallback?: boolean): boolean | undefined {
    const value = this.raw(name)
    if (value === undefined) {
      if (fallback === undefined) this.addIssue(`${name}：必填（true 或 false）`)
      return fallback
    }
    if (value === 'true') return true
    if (value === 'false') return false
    this.addIssue(`${name}：必須是 true 或 false，目前為「${value}」`)
    return undefined
  }

  positiveInt(name: string, fallback?: number): number | undefined {
    const value = this.raw(name)
    if (value === undefined) {
      if (fallback === undefined) this.addIssue(`${name}：必填（正整數）`)
      return fallback
    }
    const parsed = /^\d+$/.test(value) ? Number(value) : Number.NaN
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      this.addIssue(`${name}：必須是正整數，目前為「${value}」`)
      return undefined
    }
    return parsed
  }

  port(name: string): number | undefined {
    const value = this.positiveInt(name)
    if (value !== undefined && value > 65535) {
      this.addIssue(`${name}：必須是 1–65535 的 port，目前為 ${value}`)
      return undefined
    }
    return value
  }

  origin(name: string): string | undefined {
    const value = this.string(name)
    if (value === undefined) return undefined
    const url = parseUrl(value)
    if (url === undefined || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
      this.addIssue(`${name}：必須是 http(s) 網址，目前為「${value}」`)
      return undefined
    }
    if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
      this.addIssue(`${name}：只能是 origin（不含路徑、查詢字串），目前為「${value}」`)
      return undefined
    }
    return url.origin
  }

  postgresUrl(name: string): string | undefined {
    const value = this.string(name)
    return value === undefined ? undefined : this.validatePostgresUrl(name, value)
  }

  optionalPostgresUrl(name: string): string | undefined {
    const value = this.raw(name)
    return value === undefined ? undefined : this.validatePostgresUrl(name, value)
  }

  private validatePostgresUrl(name: string, value: string): string | undefined {
    const url = parseUrl(value)
    if (url === undefined || (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:')) {
      this.addIssue(`${name}：必須是 postgresql:// 連線字串`)
      return undefined
    }
    if (url.pathname.length <= 1) {
      this.addIssue(`${name}：連線字串缺少資料庫名稱`)
      return undefined
    }
    return value
  }
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value)
  } catch {
    // 無法解析即視為格式錯誤，由呼叫端記錄 issue
    return undefined
  }
}
