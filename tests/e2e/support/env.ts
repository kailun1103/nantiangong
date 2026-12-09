import path from 'node:path'
import { fileURLToPath } from 'node:url'

/*
 * E2E 專用環境，與開發用的根目錄 .env 完全隔離。
 * 預設值可用下列環境變數覆寫，方便多人／多個 worktree 平行執行：
 *   E2E_API_PORT（3300）、E2E_WEB_PORT（5300）
 *   E2E_DB_NAME（nantiangong_e2e，建在測試 PostgreSQL 127.0.0.1:55433 上）
 *   E2E_DATABASE_URL（完整連線字串，優先於 E2E_DB_NAME）
 *   E2E_MAILPIT_URL（http://127.0.0.1:8025）、E2E_SMTP_HOST（127.0.0.1）、E2E_SMTP_PORT（1025）
 *   E2E_NODE_ENV（production）：只影響 db:migrate／db:seed 子程序；API（scripts/start.mjs）與 web（server.ts）
 *     的 npm run start 一律強制 production，無法用此變數改變
 * 本檔同時被 Playwright（config、worker）與 Node 直接執行的 start-api.ts 載入，只能使用可擦除的 TypeScript 語法。
 */

const DEFAULT_API_PORT = 3300
const DEFAULT_WEB_PORT = 5300
const DEFAULT_DATABASE_NAME = 'nantiangong_e2e'
// compose.yaml 的 postgres-test 服務
const DEFAULT_DATABASE_SERVER = 'postgresql://nantiangong:nantiangong_test@127.0.0.1:55433'
const DEFAULT_MAILPIT_URL = 'http://127.0.0.1:8025'
const DEFAULT_SMTP_HOST = '127.0.0.1'
const DEFAULT_SMTP_PORT = 1025

// 只給本機 E2E 使用的 Session 密鑰；刻意不同於 .env.example 的範例值，production 模式才能啟動
const E2E_SESSION_SECRET = 'nantiangong-e2e-session-secret-for-local-tests-only'
// 所有請求都來自 127.0.0.1，預設限流會讓測試互相干擾；限流行為改由整合測試驗證
const E2E_RATE_LIMIT = '1000'

export const repoRoot = path.resolve(fileURLToPath(new URL('../../..', import.meta.url)))

export interface E2EEnvironment {
  readonly repoRoot: string
  readonly apiPort: number
  readonly webPort: number
  /** 瀏覽器看到的對外網址，也是 CSRF Origin 檢查的值 */
  readonly appOrigin: string
  /** Nest API 直連位址（web 代理與 SSR 用） */
  readonly apiOrigin: string
  readonly databaseUrl: string
  readonly databaseName: string
  readonly mailpitUrl: string
  /** storage-test/e2e/<資料庫名>，每次執行前清空 */
  readonly storageRoot: string
  readonly mediaRoot: string
  readonly backupRoot: string
  /** 傳給 API、web 與 db:migrate／db:seed 子程序的環境變數（優先於根 .env） */
  readonly serverEnv: Readonly<Record<string, string>>
}

let cached: E2EEnvironment | undefined

export function getE2EEnvironment(): E2EEnvironment {
  cached ??= buildEnvironment(process.env)
  return cached
}

function buildEnvironment(env: NodeJS.ProcessEnv): E2EEnvironment {
  const apiPort = readPort(env, 'E2E_API_PORT', DEFAULT_API_PORT)
  const webPort = readPort(env, 'E2E_WEB_PORT', DEFAULT_WEB_PORT)
  if (apiPort === webPort) throw new Error(`E2E_API_PORT 與 E2E_WEB_PORT 不可相同（${apiPort}）`)

  const databaseUrl = readDatabaseUrl(env)
  const databaseName = databaseNameOf(databaseUrl)
  const mailpitUrl = new URL(readString(env, 'E2E_MAILPIT_URL', DEFAULT_MAILPIT_URL)).origin
  const smtpHost = readString(env, 'E2E_SMTP_HOST', DEFAULT_SMTP_HOST)
  const smtpPort = readPort(env, 'E2E_SMTP_PORT', DEFAULT_SMTP_PORT)

  const appOrigin = `http://localhost:${webPort}`
  const apiOrigin = `http://127.0.0.1:${apiPort}`
  const storageRoot = path.join(repoRoot, 'storage-test', 'e2e', databaseName)
  const mediaRoot = path.join(storageRoot, 'media')
  const backupRoot = path.join(storageRoot, 'backups')

  const serverEnv: Record<string, string> = {
    // API 與 web 的 start 會自行強制 production；這個值實際只作用在 db:migrate／db:seed
    NODE_ENV: readString(env, 'E2E_NODE_ENV', 'production'),
    APP_ORIGIN: appOrigin,
    WEB_PORT: String(webPort),
    API_HOST: '127.0.0.1',
    API_PORT: String(apiPort),
    INTERNAL_API_ORIGIN: apiOrigin,
    DATABASE_URL: databaseUrl,
    SESSION_SECRET: E2E_SESSION_SECRET,
    SESSION_COOKIE_SECURE: 'false',
    SMTP_HOST: smtpHost,
    SMTP_PORT: String(smtpPort),
    SMTP_SECURE: 'false',
    // 空字串會蓋過根 .env 的值，確保 E2E 一律寄到 Mailpit、不帶真實帳密
    SMTP_USER: '',
    SMTP_PASSWORD: '',
    MAIL_FROM: '南天宮網站 E2E <no-reply@nantiangong.local>',
    MEDIA_ROOT: mediaRoot,
    BACKUP_ROOT: backupRoot,
    MEDIA_MAX_UPLOAD_BYTES: '78643200',
    MEDIA_MAX_PIXELS: '150000000',
    MEDIA_PROCESS_CONCURRENCY: '2',
    SWAGGER_ENABLED: 'false',
    RATE_LIMIT_LOGIN_LIMIT: E2E_RATE_LIMIT,
    RATE_LIMIT_PUBLIC_LIMIT: E2E_RATE_LIMIT,
  }

  return {
    repoRoot,
    apiPort,
    webPort,
    appOrigin,
    apiOrigin,
    databaseUrl,
    databaseName,
    mailpitUrl,
    storageRoot,
    mediaRoot,
    backupRoot,
    serverEnv,
  }
}

function readString(env: NodeJS.ProcessEnv, name: string, fallback: string): string {
  const value = env[name]?.trim()
  return value ? value : fallback
}

function readPort(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim()
  if (!raw) return fallback
  const port = /^\d+$/.test(raw) ? Number(raw) : Number.NaN
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} 必須是 1–65535 的整數，目前為「${raw}」`)
  }
  return port
}

function readDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const full = env.E2E_DATABASE_URL?.trim()
  if (full) return full
  const name = readString(env, 'E2E_DB_NAME', DEFAULT_DATABASE_NAME)
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`E2E_DB_NAME 只能包含英數字與底線，目前為「${name}」`)
  return `${DEFAULT_DATABASE_SERVER}/${name}`
}

export function databaseNameOf(databaseUrl: string): string {
  let url: URL
  try {
    url = new URL(databaseUrl)
  } catch {
    throw new Error('E2E 資料庫連線字串格式錯誤（E2E_DATABASE_URL）')
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error('E2E 資料庫連線字串必須是 postgresql://')
  }
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`E2E 資料庫名稱只能包含英數字與底線，目前為「${name}」`)
  return name
}

/** 印出連線字串時遮蔽密碼 */
export function redactDatabaseUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl)
  if (url.password) url.password = '***'
  return url.toString()
}
