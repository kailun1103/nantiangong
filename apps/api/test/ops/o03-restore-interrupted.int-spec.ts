import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DATABASE_DUMP_FILE, MANIFEST_FILE } from '../../src/modules/ops/backup-manifest'
import { dumpDatabase, parseDatabaseTarget, resolvePostgresContainer, restoreDatabase } from '../../src/modules/ops/postgres-tools'
import { RestoreService } from '../../src/modules/ops/restore.service'
import { createTestApp, readPath, type TestApp } from '../helpers'
import {
  confirmTestDatabase,
  createScratchDatabase,
  dropScratchDatabase,
  expectMaintenanceIdle,
  latestRestoreRun,
  listDirs,
  prepareRestoreScenario,
  rebuildTestSchemaIfOutdated,
  schemaSnapshot,
  waitForPsqlToFinish,
} from './fixtures'

// 還原程式在「匯入資料庫」途中被強制結束（工作管理員結束、程式當掉、關閉視窗）：
// 匯入在同一個交易內，沒有送出 COMMIT 就必須整個回復——舊資料、主鍵與索引都完整保留；
// 維護紀錄可以追查（顯示已中斷、記錄還原前備份）；之後重新執行還原可以正常完成。
describe('O03 還原被中途結束', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
    await dropScratchDatabase('ksrc')
    await dropScratchDatabase('ktgt')
    // 若修正失效導致測試庫變成半套，重建 schema，避免影響之後的測試檔
    await rebuildTestSchemaIfOutdated(t.config.database.url, t.config.storage.repoRoot)
  })

  async function query<T extends object>(url: string, sql: string): Promise<T[]> {
    const client = new Client({ connectionString: url })
    await client.connect()
    try {
      return (await client.query<T>(sql)).rows
    } finally {
      await client.end()
    }
  }

  // 依實際進度中斷。固定等 1.5 秒時，快機器可能早已把 COMMIT 寫入 psql 的輸入管線。
  // 這兩個獨立測試庫各只有一張大量資料表。確認 PostgreSQL 已匯入部分資料才結束 Node。
  async function interruptDuringCopy(child: ChildProcess, url: string) {
    const monitor = new Client({ connectionString: url })
    try {
      await monitor.connect()
      await expect.poll(async () => {
        if (child.exitCode !== null || child.signalCode !== null) return 'exited'
        const { rows } = await monitor.query<{ copying: boolean }>(`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_progress_copy p JOIN pg_stat_activity a ON a.pid=p.pid
            WHERE p.datname=current_database() AND a.application_name='psql'
              AND p.command='COPY FROM' AND p.tuples_processed >= 1000
          ) AS copying`)
        return rows[0]?.copying ? 'copying' : 'waiting'
      }, { timeout: 60_000, interval: 10 }).not.toBe('waiting')
      expect(child.exitCode, '匯入應尚未完成').toBeNull()
      expect(child.signalCode).toBeNull()
      const exited = once(child, 'exit')
      expect(child.kill('SIGKILL')).toBe(true)
      await exited
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      await monitor.end()
    }
  }

  it('restoreDatabase 執行到一半程序被結束：目標資料庫維持原狀，沒有半套的新資料表', { timeout: 300_000 }, async () => {
    // 來源有大量資料，目標有一筆舊資料
    const srcUrl = await createScratchDatabase(
      'ksrc',
      `CREATE TABLE public.admin_users (id int, auth_version int); INSERT INTO public.admin_users VALUES (1, 0);
       CREATE TABLE public.auth_tokens (id int, used_at timestamptz, revoked_at timestamptz); INSERT INTO public.auth_tokens VALUES (1, NULL, NULL);
       CREATE TABLE public.admin_sessions (id int);
       CREATE TABLE public.big (id int PRIMARY KEY, payload text);
       INSERT INTO public.big SELECT g, md5(g::text) || md5((g * 7)::text) || md5((g * 13)::text) FROM generate_series(1, 600000) g;`,
    )
    const tgtUrl = await createScratchDatabase('ktgt', 'CREATE TABLE public.marker (id int PRIMARY KEY); INSERT INTO public.marker VALUES (1);')
    const source = parseDatabaseTarget(srcUrl)
    const target = parseDatabaseTarget(tgtUrl)
    const container = await resolvePostgresContainer(source, t.config.storage.repoRoot)
    const dumpFile = join(t.config.storage.backupRoot, 'interrupted-tool.dump')
    await dumpDatabase(container, source, dumpFile)

    // 只結束 Node，容器裡的 psql 會讀到輸入結尾
    const apiDir = join(t.config.storage.repoRoot, 'apps', 'api')
    const script = `
      const { restoreDatabase } = require(${JSON.stringify(join(apiDir, 'src', 'modules', 'ops', 'postgres-tools.ts'))})
      restoreDatabase(${JSON.stringify(container)}, ${JSON.stringify(target)}, ${JSON.stringify(dumpFile)},
        { before: 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;', after: 'SELECT 1;' })`
    const child = spawn(process.execPath, ['-r', '@swc-node/register', '-e', script], { cwd: apiDir, stdio: 'ignore' })
    await interruptDuringCopy(child, tgtUrl)

    const maintenanceUrl = new URL(tgtUrl)
    maintenanceUrl.pathname = '/postgres'
    await expect
      .poll(
        async () =>
          (
            await query<{ n: number }>(
              maintenanceUrl.toString(),
              `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = '${target.database}'`,
            )
          )[0]?.n,
        { timeout: 120_000, interval: 500 },
      )
      .toBe(0)

    const [state] = await query<{ marker: boolean; markerKey: boolean; big: boolean }>(
      tgtUrl,
      `SELECT to_regclass('public.marker') IS NOT NULL AS marker, to_regclass('public.marker_pkey') IS NOT NULL AS "markerKey",
              to_regclass('public.big') IS NOT NULL AS big`,
    )
    expect(state).toEqual({ marker: true, markerKey: true, big: false })

    // 對照：完整執行時正常提交（資料、主鍵都在）
    const smallUrl = await createScratchDatabase('ksrc', 'CREATE TABLE public.small (id int PRIMARY KEY); INSERT INTO public.small VALUES (1), (2);')
    const smallDump = join(t.config.storage.backupRoot, 'interrupted-small.dump')
    await dumpDatabase(container, parseDatabaseTarget(smallUrl), smallDump)
    const lines = await restoreDatabase(container, target, smallDump, {
      before: 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;',
      after: "SELECT 'NTG_ROWS=' || count(*) FROM public.small;",
    })
    expect(lines).toEqual(['NTG_ROWS=2'])
    const [restored] = await query<{ small: boolean; key: boolean; marker: boolean }>(
      tgtUrl,
      `SELECT to_regclass('public.small') IS NOT NULL AS small, to_regclass('public.small_pkey') IS NOT NULL AS key,
              to_regclass('public.marker') IS NOT NULL AS marker`,
    )
    expect(restored).toEqual({ small: true, key: true, marker: false })
  })

  it('npm run restore 在匯入資料庫途中被結束：舊資料、主鍵與索引完整保留，紀錄顯示已中斷與還原前備份；重新執行可正常完成', { timeout: 600_000 }, async () => {
    const backupRoot = t.config.storage.backupRoot
    const mediaRoot = t.config.storage.mediaRoot
    // 備份內容要夠大，匯入需要數秒，才能在匯入途中結束程式
    const scenario = await prepareRestoreScenario(t, 'interrupted-cli', {
      beforeBackup: async () => {
        await t.prisma.$executeRaw`
          INSERT INTO audit_logs (resource_type, action, changes)
          SELECT 'bulk', 'bulk.test', jsonb_build_object('n', g, 'text', md5(g::text) || md5((g * 7)::text) || md5((g * 13)::text))
          FROM generate_series(1, 200000) g`
      },
    })
    // dump 有數 MB：備份完成後的校驗（pg_restore --list 只讀開頭）不會因為其餘內容寫不進去而失敗
    expect((await stat(join(scenario.backupDir, DATABASE_DUMP_FILE))).size).toBeGreaterThan(5_000_000)
    // 稽核紀錄（還原前自動備份會另外新增一筆 maintenance.* 紀錄，不列入比較）
    const notMaintenance = { action: { not: { startsWith: 'maintenance.' } } }
    const auditCount = await t.prisma.auditLog.count({ where: notMaintenance })
    const schemaBefore = await schemaSnapshot(t.prisma)
    const database = parseDatabaseTarget(t.config.database.url).database

    // 以實際的 CLI（與 npm run restore 相同的入口）執行，等大量資料表開始匯入後強制結束
    const apiDir = join(t.config.storage.repoRoot, 'apps', 'api')
    const child = spawn(
      process.execPath,
      ['-r', '@swc-node/register', 'src/cli/restore.ts', '--input', scenario.backupName, '--confirm-target', database],
      { cwd: apiDir, env: { ...process.env, INIT_CWD: backupRoot }, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')))
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')))
    try {
      await expect.poll(() => output, { timeout: 120_000, interval: 100 }).toContain('還原資料庫（')
      await interruptDuringCopy(child, t.config.database.url)
      expect(output).not.toContain('切換媒體目錄')
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    }
    await waitForPsqlToFinish(t.prisma)

    // 舊資料完整：備份後建立的帳號、預約、大量紀錄都在；schema（含主鍵、索引、外鍵）與中斷前相同；登入仍有效
    expect(await t.prisma.adminUser.count({ where: { id: scenario.marker.id } })).toBe(1)
    expect(await t.prisma.appointment.count({ where: { id: scenario.fixture.appointmentId } })).toBe(1)
    expect(await t.prisma.auditLog.count({ where: notMaintenance })).toBe(auditCount)
    expect(await schemaSnapshot(t.prisma)).toEqual(schemaBefore)
    await scenario.login.agent.get('/api/v1/auth/me').expect(200)
    const unused = await t.prisma.authToken.findUniqueOrThrow({ where: { id: scenario.fixture.unusedTokenId } })
    expect(unused.revokedAt).toBeNull()

    // 紀錄：本次還原仍是執行中、沒有人持有維護鎖 → 後台顯示已中斷；記錄了要還原的備份與還原前備份
    await expectMaintenanceIdle(t.prisma)
    const run = await latestRestoreRun(t.prisma)
    expect(run.status).toBe('RUNNING')
    expect(readPath(run.result, 'backupName')).toBe(scenario.backupName)
    expect(readPath(run.result, 'databaseRestored')).toBe(false)
    const safetyName = String(readPath(run.result, 'safetyBackupName'))
    await stat(join(backupRoot, safetyName, MANIFEST_FILE))
    const listing = await scenario.login.agent.get('/api/v1/admin/maintenance/runs').query({ kind: 'RESTORE' }).expect(200)
    expect(readPath(listing.body, 'data', '0')).toMatchObject({
      id: run.id,
      status: 'RUNNING',
      interrupted: true,
      backupName: scenario.backupName,
      summary: { safetyBackupName: safetyName, databaseRestored: false },
    })

    // 重新執行還原：正常完成，上次留下的媒體暫存目錄也清掉
    expect(await listDirs(mediaRoot, '.restore-staging-')).not.toEqual([])
    await delay(1_100)
    const result = await t.app.get(RestoreService).run({
      input: scenario.backupName,
      invocationCwd: backupRoot,
      initiatedBy: '整合測試',
      confirmTarget: confirmTestDatabase(t),
    })
    expect(result.backupName).toBe(scenario.backupName)
    expect(await t.prisma.adminUser.count({ where: { id: scenario.marker.id } })).toBe(0)
    expect(await t.prisma.auditLog.count({ where: { action: 'bulk.test' } })).toBe(200000)
    expect(await schemaSnapshot(t.prisma)).toEqual(schemaBefore)
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    expect(await listDirs(mediaRoot, '.pre-restore-')).toEqual([])
    // 上次中斷的紀錄保留（仍顯示已中斷），本次成功
    expect((await t.prisma.maintenanceRun.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('RUNNING')
    expect((await t.prisma.maintenanceRun.findUniqueOrThrow({ where: { id: result.runId } })).status).toBe('SUCCEEDED')
    await expectMaintenanceIdle(t.prisma)
  })

  it('資料庫覆寫完成的當下，新資料庫裡就有本次還原的紀錄：之後程式若被結束，仍可追查（已中斷、資料庫已還原、還原前備份）', { timeout: 120_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'interrupted-record')
    const observed: Array<{ stage: string; status: string | null; databaseRestored: unknown; safety: unknown }> = []
    await t.app.get(RestoreService).run({
      input: scenario.backupName,
      invocationCwd: t.config.storage.backupRoot,
      initiatedBy: '整合測試',
      confirmTarget: confirmTestDatabase(t),
      onProgress: async (event) => {
        if (event.message !== '準備媒體檔案（複製並校驗）' && event.message !== '切換媒體目錄') return
        // 這兩個時間點程式都還沒寫回維護紀錄；看到的就是程式此時被結束會留下的紀錄
        const run = await t.prisma.maintenanceRun.findFirst({ where: { kind: 'RESTORE' }, orderBy: { startedAt: 'desc' } })
        observed.push({
          stage: event.message,
          status: run?.status ?? null,
          databaseRestored: readPath(run?.result, 'databaseRestored'),
          safety: readPath(run?.result, 'safetyBackupName'),
        })
      },
    })
    expect(observed).toEqual([
      // 覆寫前（之後若中斷，交易回復，留下的就是這筆）
      { stage: '準備媒體檔案（複製並校驗）', status: 'RUNNING', databaseRestored: false, safety: expect.stringMatching(/^pre-restore-/) },
      // 覆寫後（資料庫已換成備份內容，這筆紀錄是跟著還原交易一起寫入的）
      { stage: '切換媒體目錄', status: 'RUNNING', databaseRestored: true, safety: expect.stringMatching(/^pre-restore-/) },
    ])
    expect((await latestRestoreRun(t.prisma)).status).toBe('SUCCEEDED')
    await expectMaintenanceIdle(t.prisma)
  })
})
