import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Client } from 'pg'
import { loadRootEnvFile } from '../src/config/env-file'
import { findRepoRoot } from '../src/config/repo-root'
import { resolveTestEnvironment, type TestEnvironment } from './support/test-environment'

// 整合測試開始前：確認測試庫設定安全、不存在就建立、套用 migrations、清空測試儲存目錄
export default async function globalSetup(): Promise<void> {
  loadRootEnvFile()
  const testEnv = resolveTestEnvironment()
  await ensureDatabaseExists(testEnv)
  applyMigrations(testEnv)
  rmSync(testEnv.storageRoot, { recursive: true, force: true })
  mkdirSync(testEnv.mediaRoot, { recursive: true })
  mkdirSync(testEnv.backupRoot, { recursive: true })
  console.log(`[integration] 測試資料庫：${testEnv.databaseName}；儲存目錄：${testEnv.storageRoot}`)
}

async function ensureDatabaseExists(testEnv: TestEnvironment): Promise<void> {
  const client = new Client({ connectionString: testEnv.maintenanceUrl })
  await client.connect()
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [testEnv.databaseName])
    if (existing.rowCount === 0) {
      try {
        // 名稱已通過 [a-z0-9_] 驗證，可安全放入識別字
        await client.query(`CREATE DATABASE "${testEnv.databaseName}"`)
      } catch (error) {
        // 42P04：其他程序同時建立了同名資料庫
        if (!(error instanceof Error && Reflect.get(error, 'code') === '42P04')) throw error
      }
    }
  } finally {
    await client.end()
  }
}

function applyMigrations(testEnv: TestEnvironment): void {
  const apiDir = join(findRepoRoot(), 'apps', 'api')
  const prismaCli = createRequire(join(apiDir, 'package.json')).resolve('prisma/build/index.js')
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: testEnv.databaseUrl },
    encoding: 'utf8',
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`套用測試資料庫 migrations 失敗：\n${result.stdout}\n${result.stderr}`)
  }
}
