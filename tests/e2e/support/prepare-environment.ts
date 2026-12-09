import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { parse as parseDotenv } from 'dotenv'
import { Client } from 'pg'
import { getE2EEnvironment, redactDatabaseUrl, type E2EEnvironment } from './env.ts'

/*
 * E2E 執行前的環境準備（由 start-api.ts 在 API 啟動前呼叫）：
 * 1. 安全檢查：DB 名含 e2e／test、位於本機、且不是根 .env 的 DATABASE_URL；
 * 2. 確認必要 npm scripts 與正式 build 產物存在（E2E_BUILD=1 時改為先執行 npm run build）；
 * 3. 確認 Mailpit 可連線；
 * 4. 刪除並重建 E2E DB、清空 storage-test/e2e/<DB 名>；
 * 5. npm run db:migrate、npm run db:seed（-w @nantiangong/api，帶 E2E 環境變數）。
 * 本檔由 Node 直接去除型別執行，只能使用可擦除的 TypeScript 語法。
 */

const API_WORKSPACE = '@nantiangong/api'
const WEB_WORKSPACE = '@nantiangong/web'
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

/** 前置條件或設定錯誤；start-api.ts 只印訊息、不印 stack */
export class E2ESetupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'E2ESetupError'
  }
}

export async function prepareE2EEnvironment(e2e: E2EEnvironment = getE2EEnvironment()): Promise<void> {
  assertSafeDatabaseTarget(e2e)
  assertRequiredScripts(e2e.repoRoot)

  if (isBuildRequested()) {
    log('E2E_BUILD=1：先執行 npm run build')
    await runNpm(['run', 'build'], e2e)
  } else {
    assertBuildArtifacts(e2e.repoRoot)
  }

  await assertMailpitReachable(e2e.mailpitUrl)

  log(`重建資料庫 ${redactDatabaseUrl(e2e.databaseUrl)}`)
  await recreateDatabase(e2e)
  resetStorage(e2e)

  log('套用 migrations（npm run db:migrate）')
  await runNpm(['run', 'db:migrate', '-w', API_WORKSPACE], e2e)
  log('初始化資料（npm run db:seed）')
  await runNpm(['run', 'db:seed', '-w', API_WORKSPACE], e2e)
  log('環境準備完成')
}

/**
 * 以固定參數執行 npm。Windows 的 npm 是 .cmd，必須經 shell 啟動；
 * 指令字串只由本檔的常數組成，不含外部輸入，環境變數另以 env 傳入。
 */
export function spawnNpm(args: readonly string[], e2e: E2EEnvironment): ChildProcess {
  return spawn(['npm', ...args].join(' '), {
    cwd: e2e.repoRoot,
    env: { ...process.env, ...e2e.serverEnv },
    stdio: 'inherit',
    shell: true,
  })
}

function runNpm(args: readonly string[], e2e: E2EEnvironment): Promise<void> {
  const label = `npm ${args.join(' ')}`
  return new Promise((resolve, reject) => {
    const child = spawnNpm(args, e2e)
    child.once('error', (error) => reject(new E2ESetupError(`無法執行 ${label}：${error.message}`)))
    child.once('exit', (code, signal) => {
      if (code === 0) resolve()
      else reject(new E2ESetupError(`${label} 失敗（${signal ?? `exit code ${code}`}），詳見上方輸出`))
    })
  })
}

function isBuildRequested(): boolean {
  const value = process.env.E2E_BUILD?.trim().toLowerCase()
  return value === '1' || value === 'true'
}

function log(message: string): void {
  console.log(`[e2e] ${message}`)
}

// ── 安全檢查 ────────────────────────────────────────────────

function assertSafeDatabaseTarget(e2e: E2EEnvironment): void {
  const target = new URL(e2e.databaseUrl)
  if (!/(e2e|test)/i.test(e2e.databaseName)) {
    throw new E2ESetupError(`拒絕重建資料庫「${e2e.databaseName}」：E2E 資料庫名稱必須包含 e2e 或 test`)
  }
  if (!LOOPBACK_HOSTS.has(target.hostname) && process.env.E2E_ALLOW_REMOTE_DATABASE !== 'true') {
    throw new E2ESetupError(
      `拒絕重建非本機資料庫（${target.hostname}）；確定要這麼做時請設定 E2E_ALLOW_REMOTE_DATABASE=true`,
    )
  }
  const devUrl = readRootEnvDatabaseUrl(e2e.repoRoot)
  if (devUrl !== undefined && isSameDatabase(devUrl, e2e.databaseUrl)) {
    throw new E2ESetupError(
      `拒絕重建資料庫：E2E 目標與根 .env 的 DATABASE_URL 是同一個資料庫（${redactDatabaseUrl(devUrl)}）`,
    )
  }
}

function readRootEnvDatabaseUrl(repoRoot: string): string | undefined {
  const envPath = path.join(repoRoot, '.env')
  if (!existsSync(envPath)) return undefined
  const value = parseDotenv(readFileSync(envPath)).DATABASE_URL?.trim()
  return value ? value : undefined
}

/** 以「主機＋port＋資料庫名」比較；localhost 與 127.0.0.1 視為同一台 */
function isSameDatabase(left: string, right: string): boolean {
  const key = (raw: string): string | undefined => {
    try {
      const url = new URL(raw)
      const host = LOOPBACK_HOSTS.has(url.hostname) ? 'loopback' : url.hostname.toLowerCase()
      const database = decodeURIComponent(url.pathname.replace(/^\//, '')).toLowerCase()
      return `${host}:${url.port || '5432'}/${database}`
    } catch {
      return undefined
    }
  }
  const leftKey = key(left)
  // 根 .env 的值無法解析時無從比較，保守視為相同
  return leftKey === undefined || leftKey === key(right)
}

// ── 前置條件 ────────────────────────────────────────────────

function assertRequiredScripts(repoRoot: string): void {
  const required: ReadonlyArray<{ file: string; scripts: readonly string[] }> = [
    { file: 'apps/api/package.json', scripts: ['db:migrate', 'db:seed', 'start'] },
    { file: 'apps/web/package.json', scripts: ['start'] },
    ...(isBuildRequested() ? [{ file: 'package.json', scripts: ['build'] }] : []),
  ]
  const missing: string[] = []
  for (const { file, scripts } of required) {
    const defined = readScripts(path.join(repoRoot, file))
    const absent = scripts.filter((name) => !defined.has(name))
    if (absent.length > 0) missing.push(`${file} → ${absent.join('、')}`)
  }
  if (missing.length > 0) {
    throw new E2ESetupError(
      `下列 npm scripts 尚未實作，E2E 無法建立環境：\n  - ${missing.join('\n  - ')}\n` +
        `（${API_WORKSPACE} 需要 db:migrate、db:seed、start；${WEB_WORKSPACE} 需要 start）`,
    )
  }
}

function readScripts(packageJsonPath: string): Set<string> {
  if (!existsSync(packageJsonPath)) return new Set()
  const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || !('scripts' in parsed)) return new Set()
  const scripts = parsed.scripts
  if (typeof scripts !== 'object' || scripts === null) return new Set()
  return new Set(Object.keys(scripts))
}

/**
 * 預設要求事先執行 npm run build：E2E 驗的是正式產物，且多人／多 agent 共用工作目錄時，
 * 測試過程自動 build 會互相覆寫 dist／build。產物比原始碼舊時只警告，不阻擋。
 */
function assertBuildArtifacts(repoRoot: string): void {
  // apps/api 的 start 是 node dist/main.js；web 的 start（server.ts）載入 build/server/index.js
  const apiDist = path.join(repoRoot, 'apps/api/dist')
  const apiEntry = path.join(apiDist, 'main.js')
  const webServerBuild = path.join(repoRoot, 'apps/web/build/server/index.js')
  const missing: string[] = []
  if (!existsSync(apiEntry)) missing.push('apps/api/dist/main.js')
  if (!existsSync(webServerBuild)) missing.push('apps/web/build/server/index.js')
  if (missing.length > 0) {
    throw new E2ESetupError(
      `找不到正式 build 產物：${missing.join('、')}。請先執行 npm run build，或設定 E2E_BUILD=1 讓 E2E 先建置。`,
    )
  }

  const stale: string[] = []
  if (newestMtime(path.join(repoRoot, 'apps/api/src'), ['generated']) > newestMtime(apiDist)) stale.push('apps/api')
  if (newestMtime(path.join(repoRoot, 'apps/web/src')) > statSync(webServerBuild).mtimeMs) stale.push('apps/web')
  if (stale.length > 0) {
    console.warn(`[e2e] 警告：${stale.join('、')} 的原始碼比 build 產物新，測試的可能是舊版本；請重新執行 npm run build。`)
  }
}

function newestMtime(dir: string, skipDirs: readonly string[] = []): number {
  if (!existsSync(dir)) return 0
  let newest = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!skipDirs.includes(entry.name)) newest = Math.max(newest, newestMtime(full, skipDirs))
    } else if (entry.isFile()) {
      newest = Math.max(newest, statSync(full).mtimeMs)
    }
  }
  return newest
}

async function assertMailpitReachable(mailpitUrl: string): Promise<void> {
  try {
    const response = await fetch(`${mailpitUrl}/api/v1/info`, { signal: AbortSignal.timeout(3000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
  } catch (error) {
    throw new E2ESetupError(`無法連到 Mailpit（${mailpitUrl}）：${errorMessage(error)}。請先執行 npm run infra:test:up`)
  }
}

// ── 重建資料庫與 storage ───────────────────────────────────

async function recreateDatabase(e2e: E2EEnvironment): Promise<void> {
  // 連到同一台伺服器的 postgres 維護資料庫，才能刪除／建立目標資料庫
  const maintenanceUrl = new URL(e2e.databaseUrl)
  maintenanceUrl.pathname = '/postgres'
  const client = new Client({ connectionString: maintenanceUrl.toString() })
  try {
    await client.connect()
  } catch (error) {
    throw new E2ESetupError(
      `無法連到測試 PostgreSQL（${redactDatabaseUrl(maintenanceUrl.toString())}）：${errorMessage(error)}。` +
        '請先執行 npm run infra:test:up',
    )
  }
  try {
    // 名稱已在 env.ts 驗證只含英數字與底線，可安全加引號拼入 DDL（DDL 不支援參數）
    const quoted = `"${e2e.databaseName}"`
    await client.query(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`)
    await client.query(`CREATE DATABASE ${quoted}`)
  } finally {
    await client.end()
  }
}

function resetStorage(e2e: E2EEnvironment): void {
  const allowedParent = path.join(e2e.repoRoot, 'storage-test', 'e2e')
  const relative = path.relative(allowedParent, e2e.storageRoot)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new E2ESetupError(`拒絕清空 ${e2e.storageRoot}：E2E storage 必須位於 ${allowedParent} 之下`)
  }
  rmSync(e2e.storageRoot, { recursive: true, force: true })
  mkdirSync(e2e.mediaRoot, { recursive: true })
  mkdirSync(e2e.backupRoot, { recursive: true })
}

// fetch 失敗時真正原因在 cause；連線被拒可能是含多個位址錯誤的 AggregateError
function errorMessage(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) return errorMessage(error.errors[0])
  if (!(error instanceof Error)) return String(error)
  return error.cause instanceof Error ? `${error.message}（${errorMessage(error.cause)}）` : error.message
}
