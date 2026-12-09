import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runInTransaction } from '../../src/database/transactions'
import { BackupService } from '../../src/modules/ops/backup.service'
import { DATABASE_DUMP_FILE, INCOMPLETE_MARKER, MANIFEST_FILE } from '../../src/modules/ops/backup-manifest'
import { BackupPathError } from '../../src/modules/ops/backup-paths'
import { tryMaintenanceXactLock } from '../../src/modules/ops/maintenance-lock'
import { parseDatabaseTarget, PostgresToolError, resolvePostgresContainer } from '../../src/modules/ops/postgres-tools'
import { RestoreRefusedError, RestoreService } from '../../src/modules/ops/restore.service'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'
import { clearMediaRoot, createMediaFixture, listDirs } from './fixtures'

// O03：備份期間禁止永久刪除；失敗備份不列為可用；錯誤目標／損壞 manifest 在覆寫前被拒
describe('O03 維護安全', () => {
  let t: TestApp
  let mediaRoot: string
  let backupRoot: string

  beforeAll(async () => {
    t = await createTestApp()
    mediaRoot = t.config.storage.mediaRoot
    backupRoot = t.config.storage.backupRoot
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    await clearMediaRoot(mediaRoot)
  })

  it('備份期間永久刪除媒體回 409 MAINTENANCE_LOCKED；備份結束後可刪除', { timeout: 60_000 }, async () => {
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(t, supervisor)
    const media = await createMediaFixture(t.prisma, mediaRoot, { trashed: true })

    let checkedDuringBackup = false
    await t.app.get(BackupService).run({
      output: 'o03-lock',
      invocationCwd: backupRoot,
      initiatedBy: '整合測試',
      onProgress: async (event) => {
        if (event.stage !== 'media') return
        // 交易級檢查取不到鎖
        expect(await runInTransaction(t.prisma, (tx) => tryMaintenanceXactLock(tx))).toBe(false)
        // 實際的永久刪除端點被拒，資料與檔案不動
        const response = await agent.delete(`/api/v1/admin/media/${media.id}`).expect(409)
        expect(errorCode(response.body)).toBe('MAINTENANCE_LOCKED')
        expect(await t.prisma.mediaAsset.count({ where: { id: media.id } })).toBe(1)
        // 進行中的紀錄顯示為執行中、未中斷
        const runs = await agent.get('/api/v1/admin/maintenance/runs').expect(200)
        expect(readPath(runs.body, 'data', '0')).toMatchObject({ kind: 'BACKUP', status: 'RUNNING', interrupted: false, usable: false })
        checkedDuringBackup = true
      },
    })
    expect(checkedDuringBackup).toBe(true)

    expect(await runInTransaction(t.prisma, (tx) => tryMaintenanceXactLock(tx))).toBe(true)
    await agent.delete(`/api/v1/admin/media/${media.id}`).expect(204)
    expect(await t.prisma.mediaAsset.count({ where: { id: media.id } })).toBe(0)
  })

  it('同時只能有一個備份／還原持有維護鎖', { timeout: 60_000 }, async () => {
    const backups = t.app.get(BackupService)
    let secondError: unknown
    await backups.run({
      output: 'o03-first',
      invocationCwd: backupRoot,
      initiatedBy: '整合測試',
      onProgress: async (event) => {
        if (event.stage !== 'media') return
        secondError = await backups
          .run({ output: 'o03-second', invocationCwd: backupRoot, initiatedBy: '整合測試' })
          .then(() => undefined, (error: unknown) => error)
      },
    })
    expect(secondError).toBeInstanceOf(Error)
    expect(String(secondError)).toContain('維護鎖')
    await expect(stat(join(backupRoot, 'o03-second'))).rejects.toThrow()
  })

  it('媒體檔案缺漏的備份失敗：不留下資料夾、紀錄為 FAILED 且不可用，還原拒絕', { timeout: 60_000 }, async () => {
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    await createMediaFixture(t.prisma, mediaRoot, { writeFiles: false })

    await expect(
      t.app.get(BackupService).run({ output: 'o03-failed', invocationCwd: backupRoot, initiatedBy: '整合測試' }),
    ).rejects.toThrow('媒體檔案不存在')
    await expect(stat(join(backupRoot, 'o03-failed'))).rejects.toThrow()

    const run = await t.prisma.maintenanceRun.findFirstOrThrow({ where: { kind: 'BACKUP' } })
    expect(run.status).toBe('FAILED')
    expect(run.manifestPath).toBeNull()

    const { agent } = await loginAs(t, supervisor)
    const listing = await agent.get('/api/v1/admin/maintenance/runs').expect(200)
    expect(readPath(listing.body, 'data', '0')).toMatchObject({
      kind: 'BACKUP',
      status: 'FAILED',
      usable: false,
      backupName: 'o03-failed',
    })
    expect(String(readPath(listing.body, 'data', '0', 'errorMessage'))).toContain('媒體檔案不存在')

    const restore = t.app.get(RestoreService)
    await expect(restore.prepare('o03-failed', backupRoot)).rejects.toBeInstanceOf(RestoreRefusedError)

    // 中斷後殘留的資料夾（有 INCOMPLETE 標記）也會被拒
    await mkdir(join(backupRoot, 'o03-partial'), { recursive: true })
    await writeFile(join(backupRoot, 'o03-partial', INCOMPLETE_MARKER), 'x')
    await expect(restore.prepare('o03-partial', backupRoot)).rejects.toThrow('INCOMPLETE')
  })

  it('備份路徑只允許 BACKUP_ROOT 底下一層且不覆寫既有資料夾', async () => {
    const backups = t.app.get(BackupService)
    expect(() => backups.resolveOutput('../escape', backupRoot)).toThrow(BackupPathError)
    expect(() => backups.resolveOutput(join(backupRoot, 'a', 'b'), backupRoot)).toThrow(BackupPathError)
    expect(() => backups.resolveOutput('C:\\Windows\\Temp\\x', backupRoot)).toThrow(BackupPathError)
    expect(() => backups.resolveOutput('bad name!', backupRoot)).toThrow(BackupPathError)
    await mkdir(join(backupRoot, 'o03-exists'), { recursive: true })
    await expect(backups.run({ output: 'o03-exists', invocationCwd: backupRoot, initiatedBy: '整合測試' })).rejects.toThrow(
      '已存在',
    )
  })

  it('錯誤目標、損壞或不相容的 manifest 都在覆寫前被拒，資料與媒體不變、也不建立還原前備份', { timeout: 120_000 }, async () => {
    await createMediaFixture(t.prisma, mediaRoot)
    const good = await t.app.get(BackupService).run({ output: 'o03-good', invocationCwd: backupRoot, initiatedBy: '整合測試' })
    // 備份後新增的資料：若被覆寫就會消失
    const marker = await createAdminUser(t.prisma, { role: 'ADMIN', displayName: '備份後建立' })
    const restore = t.app.get(RestoreService)
    const safetyBefore = await listDirs(backupRoot, 'pre-restore-')

    // 測試庫名稱依 TEST_DATABASE_NAME 而定，不寫死
    const tryRestore = (input: string, confirm = parseDatabaseTarget(t.config.database.url).database) =>
      restore.run({ input, invocationCwd: backupRoot, initiatedBy: '整合測試', confirmTarget: async () => confirm })

    // 確認的資料庫名稱錯誤
    await expect(tryRestore('o03-good', 'nantiangong')).rejects.toBeInstanceOf(RestoreRefusedError)
    await expect(tryRestore('o03-good', '')).rejects.toBeInstanceOf(RestoreRefusedError)

    // dump 被竄改（SHA-256 不符）
    await cp(good.absolutePath, join(backupRoot, 'o03-tampered'), { recursive: true })
    const dumpPath = join(backupRoot, 'o03-tampered', DATABASE_DUMP_FILE)
    const dump = await readFile(dumpPath)
    dump[dump.length - 1] = (dump[dump.length - 1] ?? 0) ^ 0xff
    await writeFile(dumpPath, dump)
    await expect(tryRestore('o03-tampered')).rejects.toThrow('SHA-256 不符')

    // manifest 不是 JSON、含路徑跳脫、缺檔
    const manifestText = await readFile(join(good.absolutePath, MANIFEST_FILE), 'utf8')
    const newer: unknown = JSON.parse(manifestText)
    const schema = readPath(newer, 'schema')
    const migrationList = readPath(newer, 'schema', 'migrations')
    if (typeof schema !== 'object' || schema === null || !Array.isArray(migrationList)) throw new Error('manifest 格式不符預期')
    Reflect.set(schema, 'migrations', [...migrationList, '99999999999999_future'])
    Reflect.set(schema, 'latestMigration', '99999999999999_future')
    const variants: Array<[string, string]> = [
      ['o03-not-json', '{ broken'],
      ['o03-traversal', manifestText.replace('"path": "database.dump"', '"path": "../database.dump"')],
      ['o03-newer', JSON.stringify(newer)],
    ]
    for (const [name, text] of variants) {
      await cp(good.absolutePath, join(backupRoot, name), { recursive: true })
      await writeFile(join(backupRoot, name, MANIFEST_FILE), text)
      await expect(tryRestore(name)).rejects.toBeInstanceOf(RestoreRefusedError)
    }
    await cp(good.absolutePath, join(backupRoot, 'o03-missing-manifest'), { recursive: true })
    await rm(join(backupRoot, 'o03-missing-manifest', MANIFEST_FILE))
    await expect(tryRestore('o03-missing-manifest')).rejects.toThrow('manifest.json')

    // 不存在的資料夾、BACKUP_ROOT 以外的路徑
    await expect(tryRestore('o03-nope')).rejects.toBeInstanceOf(RestoreRefusedError)
    await expect(tryRestore('../outside')).rejects.toBeInstanceOf(RestoreRefusedError)

    // 全部都沒有覆寫：備份後建立的帳號仍在、沒有產生還原前備份、沒有還原紀錄
    expect(await t.prisma.adminUser.count({ where: { id: marker.id } })).toBe(1)
    expect(await listDirs(backupRoot, 'pre-restore-')).toEqual(safetyBefore)
    expect(await t.prisma.maintenanceRun.count({ where: { kind: 'RESTORE' } })).toBe(0)
  })

  it('目標必須是本機 Compose 的 PostgreSQL', async () => {
    const repoRoot = t.config.storage.repoRoot
    await expect(
      resolvePostgresContainer(parseDatabaseTarget('postgresql://u:p@db.example.com:5432/prod'), repoRoot),
    ).rejects.toBeInstanceOf(PostgresToolError)
    await expect(
      resolvePostgresContainer(parseDatabaseTarget('postgresql://u:p@127.0.0.1:59999/nantiangong_test_ops'), repoRoot),
    ).rejects.toThrow('找不到發布 port 59999')
    const container = await resolvePostgresContainer(parseDatabaseTarget(t.config.database.url), repoRoot)
    expect(container.service).toBe('postgres-test')
  })
})
