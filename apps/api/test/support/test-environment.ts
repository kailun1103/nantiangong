import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseDotenv } from 'dotenv'
import { findRepoRoot, resolveFromRepoRoot } from '../../src/config/repo-root'

// 整合測試的資料庫與儲存位置。
// - 基礎連線：TEST_DATABASE_URL（根目錄 .env）
// - 覆寫資料庫名稱：TEST_DATABASE_NAME，例如 nantiangong_test_booking（各模組用不同 DB 避免互清資料）
// - 名稱必須含 test，且不能與開發 DATABASE_URL 指向同一個資料庫
// - MEDIA_ROOT／BACKUP_ROOT 指到 storage-test/<資料庫名稱>/ 下
export interface TestEnvironment {
  databaseUrl: string
  databaseName: string
  // 同一伺服器的 postgres 維護資料庫，用來建立測試庫
  maintenanceUrl: string
  storageRoot: string
  mediaRoot: string
  backupRoot: string
}

const DATABASE_NAME_PATTERN = /^[a-z0-9_]{1,63}$/

export function resolveTestEnvironment(env: NodeJS.ProcessEnv = process.env): TestEnvironment {
  const baseUrl = env.TEST_DATABASE_URL
  if (baseUrl === undefined || baseUrl.trim() === '') {
    throw new Error('整合測試需要 TEST_DATABASE_URL（見根目錄 .env.example）')
  }
  const url = new URL(baseUrl)
  const override = env.TEST_DATABASE_NAME?.trim()
  if (override !== undefined && override !== '') {
    if (!DATABASE_NAME_PATTERN.test(override)) {
      throw new Error(`TEST_DATABASE_NAME 只能包含小寫英數與底線：${override}`)
    }
    url.pathname = `/${override}`
  }
  const databaseName = decodeURIComponent(url.pathname.slice(1))
  if (!DATABASE_NAME_PATTERN.test(databaseName)) {
    throw new Error(`測試資料庫名稱只能包含小寫英數與底線：${databaseName}`)
  }
  if (!databaseName.includes('test')) {
    throw new Error(`測試資料庫名稱必須包含 test，以免誤刪開發資料：${databaseName}`)
  }
  for (const devUrl of developmentDatabaseUrls(env)) {
    if (pointsToSameDatabase(url, devUrl)) {
      throw new Error('測試資料庫不可與開發 DATABASE_URL 相同')
    }
  }

  const maintenance = new URL(url.toString())
  maintenance.pathname = '/postgres'
  const storageRoot = resolveFromRepoRoot(join('storage-test', databaseName))
  return {
    databaseUrl: url.toString(),
    databaseName,
    maintenanceUrl: maintenance.toString(),
    storageRoot,
    mediaRoot: join(storageRoot, 'media'),
    backupRoot: join(storageRoot, 'backups'),
  }
}

// 比對開發用的 DATABASE_URL：根目錄 .env 檔內的值，以及測試設定覆寫前保存的原始值
function developmentDatabaseUrls(env: NodeJS.ProcessEnv): URL[] {
  const candidates = new Set<string>()
  const envFile = join(findRepoRoot(), '.env')
  if (existsSync(envFile)) {
    const fromFile = parseDotenv(readFileSync(envFile)).DATABASE_URL
    if (fromFile) candidates.add(fromFile)
  }
  const original = env.NTG_DEV_DATABASE_URL ?? env.DATABASE_URL
  if (original) candidates.add(original)
  const urls: URL[] = []
  for (const candidate of candidates) {
    try {
      urls.push(new URL(candidate))
    } catch {
      // 格式錯誤的開發連線字串由 API 設定驗證回報，這裡只略過比對
      continue
    }
  }
  return urls
}

// 主機名稱可能是 localhost／127.0.0.1 的不同寫法，因此以 port＋資料庫名稱判斷（偏保守）
function pointsToSameDatabase(a: URL, b: URL): boolean {
  return (a.port || '5432') === (b.port || '5432') && a.pathname === b.pathname
}
