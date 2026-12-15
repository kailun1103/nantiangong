import { mkdir, readFile, rm, stat, truncate, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DATABASE_DUMP_FILE, MANIFEST_FILE } from '../../src/modules/ops/backup-manifest'
import { fromPosixRelative } from '../../src/modules/ops/backup-paths'
import { BackupService } from '../../src/modules/ops/backup.service'
import { MaintenanceRunsService } from '../../src/modules/ops/maintenance-runs.service'
import {
  dumpDatabase,
  parseDatabaseTarget,
  PostgresToolError,
  resolvePostgresContainer,
} from '../../src/modules/ops/postgres-tools'
import { RestoreRefusedError, RestoreService } from '../../src/modules/ops/restore.service'
import { createTestApp, loginAs, readPath, type TestApp } from '../helpers'
import {
  AFTER_BACKUP_MEDIA,
  confirmTestDatabase,
  copyBackup,
  createScratchDatabase,
  dropScratchDatabase,
  expectFailedRestoreRun,
  expectMaintenanceIdle,
  expectNothingOverwritten,
  expectOverwrittenError,
  latestRestoreRun,
  listDirs,
  prepareRestoreScenario,
  readBackupManifest,
  refreshManifestFile,
  rejectionOf,
  type RestoreScenario,
  sha256,
  snapshotMedia,
  writeBackupManifest,
} from './fixtures'

// 還原途中失敗：
// - 覆寫資料庫之前失敗（還原前備份、複製媒體、SQL 匯入）：資料庫、登入、連結與媒體都維持原狀
// - 資料庫已覆寫之後失敗：不會假裝成功；錯誤訊息明說「資料庫已被覆寫」並附上還原前備份位置與回到原狀的指令，
//   維護紀錄標示「資料庫已還原」與還原前備份；照訊息裡的指令執行可以回到原狀
// 每種情況都確認維護鎖已釋放、沒有殘留暫存目錄、維護紀錄標成 FAILED 並寫入稽核紀錄
describe('O03 還原途中失敗', () => {
  let t: TestApp
  let backupRoot: string
  let mediaRoot: string

  beforeAll(async () => {
    t = await createTestApp()
    backupRoot = t.config.storage.backupRoot
    mediaRoot = t.config.storage.mediaRoot
  })

  afterAll(async () => {
    await t.close()
    await dropScratchDatabase('nousers')
  })

  function restore(
    input: string,
    options: { confirm?: () => Promise<string>; onProgress?: (message: string) => Promise<void>; cwd?: string } = {},
  ) {
    return t.app.get(RestoreService).run({
      input,
      invocationCwd: options.cwd ?? backupRoot,
      initiatedBy: '整合測試',
      confirmTarget: options.confirm ?? confirmTestDatabase(t),
      onProgress: async (event) => {
        await options.onProgress?.(event.message)
      },
    })
  }

  // 還原前備份以「pre-restore-日期-時分秒」命名；同一秒內連續還原會撞名，測試中連續還原前先等過這一秒
  async function waitForNextSafetyBackupName(): Promise<void> {
    await delay(1_100)
  }

  // 前一個測試的最後一次還原也會建立安全備份；名稱精確到秒，新的測試先等到下一秒，避免資料夾撞名
  beforeEach(waitForNextSafetyBackupName)

  async function expectFailureAudited(runId: string): Promise<void> {
    const audit = await t.prisma.auditLog.findFirst({ where: { resourceId: runId, action: 'maintenance.restore_failed' } })
    expect(audit).not.toBeNull()
  }

  // 還原前備份是完整可用的備份（manifest 存在）
  async function expectSafetyBackupUsable(runResult: unknown): Promise<string> {
    const name = String(readPath(runResult, 'safetyBackupName'))
    await stat(join(backupRoot, name, MANIFEST_FILE))
    return name
  }

  // 資料庫已被備份內容覆寫：備份後的帳號消失、備份內的預約存在、所有登入失效、未用連結撤銷
  async function expectDatabaseRestoredFromBackup(scenario: RestoreScenario): Promise<void> {
    expect(await t.prisma.adminUser.count({ where: { id: scenario.marker.id } })).toBe(0)
    expect(await t.prisma.appointment.count({ where: { id: scenario.fixture.appointmentId } })).toBe(1)
    await scenario.login.agent.get('/api/v1/auth/me').expect(401)
    const unused = await t.prisma.authToken.findUniqueOrThrow({ where: { id: scenario.fixture.unusedTokenId } })
    expect(unused.revokedAt).not.toBeNull()
  }

  it('覆寫資料庫之前的步驟失敗（還原前備份、複製媒體、媒體被改動、媒體路徑不合法）：資料庫與媒體不變，紀錄為失敗', { timeout: 180_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'fail-early')
    const { media } = scenario.fixture

    // 1. 還原前的自動備份失敗（例如磁碟已滿）
    const backups = t.app.get(BackupService)
    vi.spyOn(backups, 'createLocked').mockRejectedValueOnce(new Error('模擬：備份磁碟已滿'))
    const first = await rejectionOf(restore(scenario.backupName))
    expect(String(first)).toContain('模擬：備份磁碟已滿')
    let run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: false, safetyBackup: false, error: '模擬：備份磁碟已滿' })
    expect(readPath(run.result, 'backupName')).toBe(scenario.backupName)
    await expectFailureAudited(run.id)
    await expectNothingOverwritten(t, scenario)

    // 2. 確認之後、複製媒體之前，備份裡的媒體檔不見了（例如備份放在拔掉的隨身碟）
    const vanished = await copyBackup(backupRoot, scenario.backupName, 'fail-media-vanished')
    const second = await rejectionOf(
      restore('fail-media-vanished', {
        confirm: async () => {
          await rm(fromPosixRelative(vanished, `media/${media.variantKey}`))
          return confirmTestDatabase(t)()
        },
      }),
    )
    expect(readPath(second, 'code')).toBe('ENOENT')
    run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: false, safetyBackup: true, error: 'ENOENT' })
    await expectSafetyBackupUsable(run.result)
    await expectFailureAudited(run.id)
    await expectNothingOverwritten(t, scenario)

    await waitForNextSafetyBackupName()
    // 3. 確認之後媒體檔被改動（大小相同、內容不同）：複製時逐檔重算 SHA-256 發現
    const changed = await copyBackup(backupRoot, scenario.backupName, 'fail-media-changed')
    const third = await rejectionOf(
      restore('fail-media-changed', {
        confirm: async () => {
          const path = fromPosixRelative(changed, `media/${media.originalKey}`)
          const data = await readFile(path)
          data[10] = (data[10] ?? 0) ^ 0xff
          await writeFile(path, data)
          return confirmTestDatabase(t)()
        },
      }),
    )
    expect(third).toBeInstanceOf(RestoreRefusedError)
    expect(String(third)).toContain(`媒體檔案在校驗後被改動：media/${media.originalKey}`)
    run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: false, safetyBackup: true, error: '媒體檔案在校驗後被改動' })
    await expectNothingOverwritten(t, scenario)

    await waitForNextSafetyBackupName()
    // 4. manifest 列出 originals／variants 以外的媒體路徑（檔案與雜湊都正確）
    const strayPath = 'media/elsewhere/ab/stray.bin'
    const stray = await copyBackup(backupRoot, scenario.backupName, 'fail-media-stray')
    const strayData = Buffer.from('不該被還原到媒體目錄的檔案')
    await mkdir(join(stray, 'media', 'elsewhere', 'ab'), { recursive: true })
    await writeFile(fromPosixRelative(stray, strayPath), strayData)
    const manifest = await readBackupManifest(stray)
    await writeBackupManifest(stray, {
      ...manifest,
      files: [...manifest.files, { path: strayPath, sha256: sha256(strayData), bytes: strayData.length }],
    })
    const fourth = await rejectionOf(restore('fail-media-stray'))
    expect(fourth).toBeInstanceOf(RestoreRefusedError)
    expect(String(fourth)).toContain(`不在 originals／variants 內：${strayPath}`)
    run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: false, safetyBackup: true, error: strayPath })
    await expectNothingOverwritten(t, scenario)

    // 四次失敗都留下紀錄；之前的維護紀錄不受影響
    expect(await t.prisma.maintenanceRun.count({ where: { kind: 'RESTORE', status: 'FAILED' } })).toBe(4)
    expect(await t.prisma.maintenanceRun.count({ where: { kind: 'RESTORE', status: { not: 'FAILED' } } })).toBe(0)
  })

  it('SQL 匯入失敗（dump 截短、或交易最後一步失敗）：整個還原交易回復，資料庫、登入、連結都不變', { timeout: 180_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'fail-sql')
    const usersBefore = await t.prisma.adminUser.findMany({ select: { id: true, authVersion: true }, orderBy: { id: 'asc' } })

    // 1. dump 只剩前半段，但 manifest 依截短後的檔案記錄（大小、SHA-256 都對得上）：pg_restore 轉換到一半失敗
    const truncated = await copyBackup(backupRoot, scenario.backupName, 'fail-sql-truncated')
    const dumpPath = join(truncated, DATABASE_DUMP_FILE)
    await truncate(dumpPath, Math.floor((await readFile(dumpPath)).length / 2))
    await refreshManifestFile(truncated, DATABASE_DUMP_FILE)
    const first = await rejectionOf(restore('fail-sql-truncated'))
    expect(first).toBeInstanceOf(PostgresToolError)
    expect(String(first)).toContain('pg_restore 轉換失敗')
    let run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: false, safetyBackup: true, error: 'pg_restore 轉換失敗' })
    await expectFailureAudited(run.id)
    await expectNothingOverwritten(t, scenario)

    await waitForNextSafetyBackupName()
    // 2. dump 可以完整轉換並載入，但缺少必要資料表：已刪除、重建的 schema 在交易最後一步失敗時全部回復
    const nousersUrl = await createScratchDatabase('nousers', 'CREATE TABLE public.placeholder (id int); INSERT INTO public.placeholder VALUES (1);')
    const foreign = await copyBackup(backupRoot, scenario.backupName, 'fail-sql-postlude')
    await rm(join(foreign, DATABASE_DUMP_FILE))
    const foreignTarget = parseDatabaseTarget(nousersUrl)
    await dumpDatabase(await resolvePostgresContainer(foreignTarget, t.config.storage.repoRoot), foreignTarget, join(foreign, DATABASE_DUMP_FILE))
    await refreshManifestFile(foreign, DATABASE_DUMP_FILE)
    const second = await rejectionOf(restore('fail-sql-postlude'))
    expect(second).toBeInstanceOf(PostgresToolError)
    expect(String(second)).toContain('還原交易失敗並已回復')
    expect(String(second)).toContain('admin_users')
    run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: false, safetyBackup: true, error: '還原交易失敗並已回復' })
    await expectNothingOverwritten(t, scenario)
    const placeholder = await t.prisma.$queryRaw<Array<{ exists: boolean }>>`SELECT to_regclass('public.placeholder') IS NOT NULL AS "exists"`
    expect(placeholder[0]?.exists).toBe(false)

    // 撤銷登入與連結和還原在同一個交易：交易回復後，所有帳號的 auth_version 也沒變
    expect(await t.prisma.adminUser.findMany({ select: { id: true, authVersion: true }, orderBy: { id: 'asc' } })).toEqual(usersBefore)
  })

  it('資料庫已覆寫後筆數核對失敗：媒體不切換、紀錄標示資料庫已還原；可用還原前備份回到原狀', { timeout: 180_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'fail-counts')
    const dir = await copyBackup(backupRoot, scenario.backupName, 'fail-counts-edited')
    const manifest = await readBackupManifest(dir)
    await writeBackupManifest(dir, { ...manifest, database: { ...manifest.database, counts: { ...manifest.database.counts, appointments: 99 } } })
    const runsBefore = await t.prisma.maintenanceRun.findMany({ select: { id: true, kind: true, status: true } })

    const error = await rejectionOf(restore('fail-counts-edited'))
    const { safetyName, safetyPath } = await expectOverwrittenError(t, error, {
      backupName: 'fail-counts-edited',
      reason: '還原後資料筆數與備份不符：appointments（備份 99、還原 1）',
      media: '仍是還原前的檔案（未切換）',
    })

    // 資料庫是備份內容；媒體目錄沒有切換（仍是還原前的檔案，包含備份後才放入的檔案）
    await expectDatabaseRestoredFromBackup(scenario)
    expect(await snapshotMedia(mediaRoot)).toEqual(scenario.mediaBefore)
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    expect(await listDirs(mediaRoot, '.pre-restore-')).toEqual([])
    await expectMaintenanceIdle(t.prisma)

    // 維護紀錄：覆寫前的紀錄都寫回，本次還原標成失敗並註明資料庫已還原與還原前備份
    const run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: true, safetyBackup: true, error: '還原後資料筆數與備份不符' })
    await expectFailureAudited(run.id)
    const runsAfter = await t.prisma.maintenanceRun.findMany({ select: { id: true, kind: true, status: true } })
    for (const before of runsBefore) expect(runsAfter).toContainEqual(before)
    expect(await expectSafetyBackupUsable(run.result)).toBe(safetyName)
    expect(runsAfter).toContainEqual(expect.objectContaining({ kind: 'BACKUP', status: 'SUCCEEDED' }))

    await waitForNextSafetyBackupName()
    // 照錯誤訊息的指令（在專案根目錄執行 npm run restore -- --input 訊息中的路徑）還原：
    // 備份後建立的帳號回來；媒體只保留有資料庫紀錄的檔案
    const recovered = await restore(safetyPath, { cwd: t.config.storage.repoRoot })
    expect(recovered.backupName).toBe(safetyName)
    expect(await t.prisma.adminUser.count({ where: { id: scenario.marker.id } })).toBe(1)
    const { [AFTER_BACKUP_MEDIA]: orphan, ...referenced } = scenario.mediaBefore
    expect(orphan).toBeDefined()
    expect(await snapshotMedia(mediaRoot)).toEqual(referenced)
    const again = await loginAs(t, scenario.supervisor)
    await again.agent.get('/api/v1/auth/me').expect(200)
    await expectMaintenanceIdle(t.prisma)
  })

  it('資料庫與媒體都切換後關聯檢查失敗（manifest 漏列媒體檔）：不標示成功，紀錄為失敗', { timeout: 120_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'fail-relations')
    const { media } = scenario.fixture
    const dir = await copyBackup(backupRoot, scenario.backupName, 'fail-relations-edited')
    const manifest = await readBackupManifest(dir)
    await writeBackupManifest(dir, { ...manifest, files: manifest.files.filter((file) => file.path !== `media/${media.variantKey}`) })

    const error = await rejectionOf(restore('fail-relations-edited'))
    await expectOverwrittenError(t, error, {
      backupName: 'fail-relations-edited',
      reason: `還原後資料與媒體關聯檢查失敗：${media.variantKey}（不在備份 manifest 中）`,
      media: '已換成備份的內容',
    })

    // 資料庫與媒體都已切換成備份內容（只缺漏列的衍生圖）
    await expectDatabaseRestoredFromBackup(scenario)
    expect(await snapshotMedia(mediaRoot)).toEqual({ [media.originalKey]: media.originalSha256 })
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    expect(await listDirs(mediaRoot, '.pre-restore-')).toEqual([])
    await expectMaintenanceIdle(t.prisma)

    const run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: true, safetyBackup: true, error: '不在備份 manifest 中' })
    await expectFailureAudited(run.id)
    // 只有一筆還原紀錄（覆寫前已寫回的紀錄不會因失敗再寫一次）
    expect(await t.prisma.maintenanceRun.count({ where: { kind: 'RESTORE' } })).toBe(1)
  })

  it('切換媒體目錄時連暫存目錄都建不起來：錯誤訊息說明資料庫已被覆寫、媒體未切換，並附上還原前備份位置與指令', { timeout: 120_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'fail-before-swap')
    let runId: string | null = null
    let blocker: string | null = null
    const error = await rejectionOf(
      restore(scenario.backupName, {
        onProgress: async (message) => {
          if (runId === null) {
            const running = await t.prisma.maintenanceRun.findFirst({ where: { kind: 'RESTORE', status: 'RUNNING' } })
            runId = running?.id ?? null
          }
          if (message === '切換媒體目錄' && runId !== null) {
            // 在暫存舊媒體的位置放一個同名檔案，讓建立目錄失敗
            blocker = join(mediaRoot, `.pre-restore-${runId}`)
            await writeFile(blocker, 'blocker')
          }
        },
      }),
    )
    expect(blocker).not.toBeNull()
    await expectOverwrittenError(t, error, {
      backupName: scenario.backupName,
      reason: '切換媒體目錄失敗',
      media: '仍是還原前的檔案（未切換）',
    })

    await expectDatabaseRestoredFromBackup(scenario)
    // 擋路的檔案不是還原程式建立的，不會被刪除
    if (blocker !== null) expect(await readFile(blocker, 'utf8')).toBe('blocker')
    if (blocker !== null) await rm(blocker)
    expect(await snapshotMedia(mediaRoot)).toEqual(scenario.mediaBefore)
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    await expectMaintenanceIdle(t.prisma)
    const run = await latestRestoreRun(t.prisma)
    expect(run.id).toBe(runId)
    expectFailedRestoreRun(run, { databaseRestored: true, safetyBackup: true, error: 'mkdir' })
  })

  it('連失敗紀錄都寫不進去時：仍回報原本的錯誤，紀錄在後台顯示為已中斷', { timeout: 120_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'fail-record')
    vi.spyOn(t.app.get(BackupService), 'createLocked').mockRejectedValueOnce(new Error('模擬：原本的錯誤'))
    vi.spyOn(t.app.get(MaintenanceRunsService), 'fail').mockRejectedValueOnce(new Error('模擬：資料庫連線中斷'))

    const error = await rejectionOf(restore(scenario.backupName))
    expect(String(error)).toContain('模擬：原本的錯誤')
    await expectNothingOverwritten(t, scenario)

    // 紀錄停在執行中；沒有人持有維護鎖，後台據此顯示「已中斷」而不是一直執行中
    const run = await latestRestoreRun(t.prisma)
    expect(run.status).toBe('RUNNING')
    const listing = await scenario.login.agent.get('/api/v1/admin/maintenance/runs').query({ kind: 'RESTORE' }).expect(200)
    expect(readPath(listing.body, 'data', '0')).toMatchObject({ id: run.id, status: 'RUNNING', interrupted: true })
  })
})
