import { appendFile, mkdir, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadAppConfig } from '../../src/config/app-config'
import { AuditService } from '../../src/modules/audit/audit.service'
import { DATABASE_DUMP_FILE, MANIFEST_FILE } from '../../src/modules/ops/backup-manifest'
import { fromPosixRelative } from '../../src/modules/ops/backup-paths'
import { BackupService } from '../../src/modules/ops/backup.service'
import { CliArgsError } from '../../src/modules/ops/cli-args'
import { isMaintenanceLockHeld, MAINTENANCE_LOCK_KEY, MaintenanceLockError } from '../../src/modules/ops/maintenance-lock'
import { MaintenanceRunsService } from '../../src/modules/ops/maintenance-runs.service'
import { parseDatabaseTarget } from '../../src/modules/ops/postgres-tools'
import { type RestorePlan, RestoreRefusedError, RestoreService } from '../../src/modules/ops/restore.service'
import { createTestApp, type TestApp } from '../helpers'
import {
  confirmTestDatabase,
  copyBackup,
  createScratchDatabase,
  dropScratchDatabase,
  expectNothingOverwritten,
  listDirs,
  prepareRestoreScenario,
  readBackupManifest,
  rejectionOf,
  type RestoreScenario,
  writeBackupManifest,
} from './fixtures'

// O03 補充：各種損壞、不相容、目標錯誤、未確認、維護鎖被占用的情況，都要在覆寫前停止。
// 每一種情況都確認：資料庫與媒體沒變、沒有產生還原前備份、沒有還原紀錄、維護鎖已釋放。
describe('O03 還原在覆寫前拒絕', () => {
  let t: TestApp
  let backupRoot: string

  beforeAll(async () => {
    t = await createTestApp()
    backupRoot = t.config.storage.backupRoot
  })

  afterAll(async () => {
    await t.close()
    await dropScratchDatabase('empty')
  })

  // 用指定的確認方式還原；記錄確認函式是否被呼叫（被呼叫代表前置檢查都通過了）
  function restoreWith(input: string, confirm: (plan: RestorePlan) => Promise<string>, service = t.app.get(RestoreService)) {
    const calls: RestorePlan[] = []
    const promise = service.run({
      input,
      invocationCwd: backupRoot,
      initiatedBy: '整合測試',
      confirmTarget: async (plan) => {
        calls.push(plan)
        return confirm(plan)
      },
    })
    return { promise, calls }
  }

  async function expectRefusedBeforeConfirm(input: string, message: string): Promise<void> {
    const { promise, calls } = restoreWith(input, confirmTestDatabase(t))
    const error = await rejectionOf(promise)
    expect(error, input).toBeInstanceOf(RestoreRefusedError)
    expect(String(error), input).toContain(message)
    // 前置檢查就被拒，不會顯示確認畫面
    expect(calls, input).toHaveLength(0)
  }

  // 開始時就有的還原前備份（BACKUP_ROOT 在同一次執行的各測試檔之間共用）
  let safetyBackupsAtStart: string[] = []

  async function prepare(name: string): Promise<RestoreScenario> {
    const scenario = await prepareRestoreScenario(t, name)
    safetyBackupsAtStart = await listDirs(backupRoot, 'pre-restore-')
    return scenario
  }

  async function expectNoRestoreAttempt(scenario: RestoreScenario): Promise<void> {
    await expectNothingOverwritten(t, scenario)
    expect(await listDirs(backupRoot, 'pre-restore-')).toEqual(safetyBackupsAtStart)
    expect(await t.prisma.maintenanceRun.count({ where: { kind: 'RESTORE' } })).toBe(0)
  }

  it('備份檔案損壞：缺檔、大小不符、內容被換、dump 截短或遺失、manifest 空白或變成資料夾，都在確認前被拒', { timeout: 120_000 }, async () => {
    const scenario = await prepare('refuse-files')
    const { media } = scenario.fixture
    const originalPath = `media/${media.originalKey}`
    const variantPath = `media/${media.variantKey}`

    const cases: Array<{ name: string; damage: (dir: string) => Promise<void>; message: string }> = [
      { name: 'refuse-media-missing', damage: (dir) => rm(fromPosixRelative(dir, originalPath)), message: `${originalPath}（檔案不存在）` },
      { name: 'refuse-media-size', damage: (dir) => appendFile(fromPosixRelative(dir, variantPath), 'x'), message: `${variantPath}（大小不符）` },
      {
        name: 'refuse-media-content',
        damage: async (dir) => {
          // 同樣大小、內容不同（例如磁碟位元錯誤）：只有 SHA-256 能發現
          const path = fromPosixRelative(dir, originalPath)
          const data = await readFile(path)
          data[0] = (data[0] ?? 0) ^ 0x01
          await writeFile(path, data)
        },
        message: `${originalPath}（SHA-256 不符）`,
      },
      {
        name: 'refuse-dump-truncated',
        damage: async (dir) => {
          const path = join(dir, DATABASE_DUMP_FILE)
          await truncate(path, Math.floor((await readFile(path)).length / 2))
        },
        message: `${DATABASE_DUMP_FILE}（大小不符）`,
      },
      { name: 'refuse-dump-missing', damage: (dir) => rm(join(dir, DATABASE_DUMP_FILE)), message: `${DATABASE_DUMP_FILE}（檔案不存在）` },
      { name: 'refuse-manifest-empty', damage: (dir) => writeFile(join(dir, MANIFEST_FILE), ''), message: 'manifest 無效' },
      {
        // manifest.json 不是檔案而是資料夾（例如手動整理時放錯）：一樣是拒絕還原，不是程式錯誤
        name: 'refuse-manifest-dir',
        damage: async (dir) => {
          await rm(join(dir, MANIFEST_FILE))
          await mkdir(join(dir, MANIFEST_FILE))
        },
        message: '無法讀取 manifest.json',
      },
    ]
    for (const item of cases) {
      const dir = await copyBackup(backupRoot, scenario.backupName, item.name)
      await item.damage(dir)
      await expectRefusedBeforeConfirm(item.name, item.message)
    }

    // 多個問題一次列出
    const multi = await copyBackup(backupRoot, scenario.backupName, 'refuse-multi')
    await rm(fromPosixRelative(multi, originalPath))
    await rm(fromPosixRelative(multi, variantPath))
    await expectRefusedBeforeConfirm('refuse-multi', `${originalPath}（檔案不存在）；${variantPath}（檔案不存在）`)

    await expectNoRestoreAttempt(scenario)
  })

  it('版本或格式不相容：manifest 版本、備份格式、應用程式、migrations 缺漏或順序不同，都在確認前被拒', { timeout: 120_000 }, async () => {
    const scenario = await prepare('refuse-version')
    const manifest = await readBackupManifest(scenario.backupDir)
    const migrations = manifest.schema.migrations
    expect(migrations.length).toBeGreaterThanOrEqual(3)
    const [first, second, ...rest] = migrations
    const withMigrations = (list: string[]) => ({
      ...manifest,
      schema: { migrations: list, latestMigration: list.at(-1) ?? null },
    })

    const cases: Array<{ name: string; manifest: unknown; message: string }> = [
      { name: 'refuse-format-version', manifest: { ...manifest, formatVersion: 2 }, message: '不支援的 manifest 版本：2' },
      { name: 'refuse-format', manifest: { ...manifest, format: 'other-backup' }, message: '格式不是南天宮網站備份' },
      {
        name: 'refuse-dump-format',
        manifest: { ...manifest, database: { ...manifest.database, format: 'plain-sql' } },
        message: '不支援的資料庫備份格式',
      },
      {
        name: 'refuse-app',
        manifest: { ...manifest, app: { ...manifest.app, name: '@someone-else/api' } },
        message: '備份來自不同的應用程式（@someone-else/api）',
      },
      // 第一、二個 migration 對調
      { name: 'refuse-order', manifest: withMigrations([second ?? '', first ?? '', ...rest]), message: '順序與目前程式不一致' },
      // 中間少了一個 migration：不是目前程式的前段，無法只靠補套用後面的 migrations 升級
      { name: 'refuse-gap', manifest: withMigrations([first ?? '', ...rest]), message: '順序與目前程式不一致' },
      { name: 'refuse-no-migrations', manifest: withMigrations([]), message: '不含任何已套用的 migration' },
    ]
    for (const item of cases) {
      const dir = await copyBackup(backupRoot, scenario.backupName, item.name)
      await writeBackupManifest(dir, item.manifest)
      await expectRefusedBeforeConfirm(item.name, item.message)
    }

    await expectNoRestoreAttempt(scenario)
  })

  it('確認目標：名稱大小寫不同、空白、多打字、確認被中止都不做任何變更；確認畫面出現時尚未變更任何東西', { timeout: 120_000 }, async () => {
    const scenario = await prepare('refuse-confirm')
    const database = parseDatabaseTarget(t.config.database.url).database

    for (const typed of [database.toUpperCase(), '   ', `${database}_2`, `${database}.`]) {
      const { promise, calls } = restoreWith(scenario.backupName, async () => typed)
      const error = await rejectionOf(promise)
      expect(error, typed).toBeInstanceOf(RestoreRefusedError)
      expect(String(error)).toContain('不符，未做任何變更')
      expect(calls).toHaveLength(1)
    }

    // 非互動環境又沒有 --confirm-target：CLI 的確認函式丟出錯誤，還原以原錯誤結束
    const aborted = restoreWith(scenario.backupName, async () => {
      throw new CliArgsError('目前不是互動式終端機；自動化請加上 --confirm-target <目標資料庫名稱>')
    })
    expect(await rejectionOf(aborted.promise)).toBeInstanceOf(CliArgsError)

    // 確認畫面顯示的資訊正確；此時還沒有持有維護鎖、沒有還原前備份、沒有還原紀錄
    const inspected = restoreWith(scenario.backupName, async (plan) => {
      expect(plan.target.database).toBe(database)
      expect(plan.targetLabel).toContain(database)
      expect(plan.targetLabel).toContain('postgres-test')
      expect(plan.mediaRoot).toBe(t.config.storage.mediaRoot)
      expect(plan.displayPath.endsWith(scenario.backupName)).toBe(true)
      expect(plan.pendingMigrations).toEqual([])
      // 測試 API 本身連著目標資料庫：CLI 會提醒先停止 API
      expect(plan.otherConnections).toBeGreaterThan(0)
      expect(await isMaintenanceLockHeld(t.prisma)).toBe(false)
      expect(await listDirs(backupRoot, 'pre-restore-')).toEqual(safetyBackupsAtStart)
      expect(await t.prisma.maintenanceRun.count({ where: { kind: 'RESTORE' } })).toBe(0)
      return 'not-the-target'
    })
    expect(await rejectionOf(inspected.promise)).toBeInstanceOf(RestoreRefusedError)
    expect(inspected.calls).toHaveLength(1)

    await expectNoRestoreAttempt(scenario)
  })

  it('目標不是本機 Compose 的資料庫，或目標資料庫尚未建立資料表：在確認前被拒，目標不變', { timeout: 120_000 }, async () => {
    const scenario = await prepare('refuse-target')
    const serviceFor = (databaseUrl: string) =>
      new RestoreService(
        t.prisma,
        loadAppConfig({ DATABASE_URL: databaseUrl }),
        t.app.get(MaintenanceRunsService),
        t.app.get(BackupService),
        t.app.get(AuditService),
      )
    const refuse = async (databaseUrl: string, message: string) => {
      const { promise, calls } = restoreWith(scenario.backupName, confirmTestDatabase(t), serviceFor(databaseUrl))
      const error = await rejectionOf(promise)
      expect(error, databaseUrl).toBeInstanceOf(RestoreRefusedError)
      expect(String(error)).toContain(message)
      expect(calls).toHaveLength(0)
    }

    await refuse('postgresql://ntg:secret@db.example.com:5432/nantiangong_test_remote', '不是本機')
    // 本機但沒有 Compose 容器發布這個 port
    await refuse('postgresql://ntg:secret@127.0.0.1:59999/nantiangong_test_other', '找不到發布 port 59999')

    // 同一台測試 PostgreSQL 上、尚未 migrate 的資料庫
    const emptyUrl = await createScratchDatabase('empty', 'CREATE TABLE public.placeholder (id int); INSERT INTO public.placeholder VALUES (1);')
    await refuse(emptyUrl, '目標資料庫尚未建立資料表')
    const client = new Client({ connectionString: emptyUrl })
    await client.connect()
    try {
      const tables = await client.query<{ name: string }>("SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public'")
      expect(tables.rows.map((row) => row.name)).toEqual(['placeholder'])
    } finally {
      await client.end()
    }

    await expectNoRestoreAttempt(scenario)
  })

  it('另一個備份或還原持有維護鎖：還原拒絕執行，不建立紀錄也不做還原前備份', { timeout: 120_000 }, async () => {
    const scenario = await prepare('refuse-locked')
    const holder = new Client({ connectionString: t.config.database.url, application_name: 'o03-lock-holder' })
    await holder.connect()
    try {
      await holder.query('SELECT pg_advisory_lock($1::bigint)', [MAINTENANCE_LOCK_KEY])
      const { promise, calls } = restoreWith(scenario.backupName, confirmTestDatabase(t))
      const error = await rejectionOf(promise)
      expect(error).toBeInstanceOf(MaintenanceLockError)
      expect(String(error)).toContain('維護鎖已被占用')
      // 前置檢查與確認都通過，取鎖才失敗
      expect(calls).toHaveLength(1)
    } finally {
      await holder.query('SELECT pg_advisory_unlock($1::bigint)', [MAINTENANCE_LOCK_KEY])
      await holder.end()
    }

    await expectNoRestoreAttempt(scenario)
  })
})
