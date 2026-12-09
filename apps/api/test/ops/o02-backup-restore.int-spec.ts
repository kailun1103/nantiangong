import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { BackupService } from '../../src/modules/ops/backup.service'
import { INCOMPLETE_MARKER, MANIFEST_FILE, hashFile } from '../../src/modules/ops/backup-manifest'
import { listCodeMigrations } from '../../src/modules/ops/ops-database'
import { parseDatabaseTarget } from '../../src/modules/ops/postgres-tools'
import { RestoreService } from '../../src/modules/ops/restore.service'
import { createAdminUser, createTestApp, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'
import { clearMediaRoot, createOpsFixture, listDirs, writeMediaFile } from './fixtures'

// O02：獨立測試環境建立預約、內容與圖片 → 備份 → 改動／清空 → 還原 → 核對資料、檔案、版本、引用；舊登入與未用連結已撤銷
describe('O02 備份與還原', () => {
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

  it('完整備份後清空資料，還原可找回預約、公開內容、媒體與引用，並撤銷舊登入與未用連結', { timeout: 120_000 }, async () => {
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const admin = await createAdminUser(t.prisma, { role: 'ADMIN' })
    const fixture = await createOpsFixture(t.prisma, mediaRoot, { supervisorId: supervisor.id, adminId: admin.id })
    const before = await loginAs(t, supervisor)
    await before.agent.get('/api/v1/auth/me').expect(200)
    const versionsAtBackup = new Map(
      (await t.prisma.adminUser.findMany({ select: { id: true, authVersion: true } })).map((u) => [u.id, u.authVersion]),
    )

    // 備份
    const backups = t.app.get(BackupService)
    const stages: string[] = []
    const backup = await backups.run({
      output: 'o02-full',
      invocationCwd: backupRoot,
      initiatedBy: '整合測試',
      onProgress: (event) => {
        stages.push(event.stage)
      },
    })
    expect(stages).toEqual(['lock', 'snapshot', 'media', 'verify', 'done'])
    const codeMigrations = await listCodeMigrations(t.config.storage.repoRoot)
    const { manifest } = backup
    expect(manifest.schema.latestMigration).toBe(codeMigrations.at(-1))
    expect(manifest.app.name).toBe('@nantiangong/api')
    expect(manifest.database.counts).toMatchObject({ appointments: 1, content_entries: 1, media_assets: 1, media_variants: 1 })
    expect(manifest.database.excludedTableData).toEqual(['public.admin_sessions'])
    expect(manifest.files.map((file) => file.path).sort()).toEqual(
      ['database.dump', `media/${fixture.media.originalKey}`, `media/${fixture.media.variantKey}`].sort(),
    )
    const originalEntry = manifest.files.find((file) => file.path === `media/${fixture.media.originalKey}`)
    expect(originalEntry?.sha256).toBe(fixture.media.originalSha256)
    // manifest 與資料夾內容：沒有未完成標記、不含連線字串或 secret
    await expect(stat(join(backup.absolutePath, INCOMPLETE_MARKER))).rejects.toThrow()
    const manifestText = await readFile(join(backup.absolutePath, MANIFEST_FILE), 'utf8')
    expect(manifestText).not.toContain(t.config.session.secret)
    expect(manifestText).not.toContain('postgresql://')
    expect(manifestText).not.toMatch(/nantiangong_test@/)
    const backupRun = await t.prisma.maintenanceRun.findUniqueOrThrow({ where: { id: backup.runId } })
    expect(backupRun).toMatchObject({ kind: 'BACKUP', status: 'SUCCEEDED', manifestPath: `o02-full/${MANIFEST_FILE}` })

    // 備份後才建立的登入
    const after = await loginAs(t, admin)
    await after.agent.get('/api/v1/auth/me').expect(200)

    // 改動與清空：刪預約、改草稿、新增內容、刪掉媒體檔並放一個多餘檔案
    await t.prisma.appointmentLog.deleteMany()
    await t.prisma.appointment.deleteMany()
    await t.prisma.contentEntry.update({
      where: { id: fixture.serviceEntryId },
      data: { draftPayload: { name: '被改掉的草稿' }, draftVersion: 3 },
    })
    await t.prisma.contentEntry.create({ data: { kind: 'EVENT', slug: 'after-backup', draftPayload: { title: '備份後新增' } } })
    await clearMediaRoot(mediaRoot)
    await writeMediaFile(mediaRoot, 'originals/zz/orphan.jpg', Buffer.from('orphan'))

    // 還原
    const restore = t.app.get(RestoreService)
    const restoreStarted = Date.now()
    const result = await restore.run({
      input: 'o02-full',
      invocationCwd: backupRoot,
      initiatedBy: '整合測試',
      confirmTarget: async (plan) => {
        expect(plan.target.database).toBe(parseDatabaseTarget(t.config.database.url).database)
        expect(plan.mediaRoot).toBe(mediaRoot)
        expect(plan.pendingMigrations).toEqual([])
        return plan.target.database
      },
    })
    const restoreMs = Date.now() - restoreStarted
    console.log(
      `[O02] 備份 ${backup.durationMs} ms、還原 ${restoreMs} ms；manifest：檔案 ${manifest.files.length}、schema ${manifest.schema.latestMigration}、筆數 ${JSON.stringify(manifest.database.counts)}`,
    )

    // 資料
    const appointment = await t.prisma.appointment.findUniqueOrThrow({
      where: { id: fixture.appointmentId },
      include: { logs: true },
    })
    expect(appointment.reference).toBe(fixture.appointmentReference)
    expect(appointment.logs).toHaveLength(1)
    const entry = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: fixture.serviceEntryId } })
    expect(readPath(entry.draftPayload, 'name')).toBe('安太歲')
    expect(entry.publishedRevisionId).toBe(fixture.publishedRevisionId)
    expect(await t.prisma.contentEntry.count({ where: { slug: 'after-backup' } })).toBe(0)
    expect(
      await t.prisma.contentMediaRef.count({ where: { mediaId: fixture.media.id, revisionId: fixture.publishedRevisionId } }),
    ).toBe(1)

    // 媒體檔案與內容一致，多餘檔案已移除
    const original = await hashFile(join(mediaRoot, ...fixture.media.originalKey.split('/')))
    expect(original.sha256).toBe(fixture.media.originalSha256)
    const variant = await hashFile(join(mediaRoot, ...fixture.media.variantKey.split('/')))
    expect(variant.sha256).toBe(fixture.media.variantSha256)
    await expect(stat(join(mediaRoot, 'originals', 'zz', 'orphan.jpg'))).rejects.toThrow()
    expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
    expect(await listDirs(mediaRoot, '.pre-restore-')).toEqual([])

    // 版本
    const migrations = await t.prisma.$queryRaw<Array<{ name: string }>>`
      SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name`
    expect(migrations.at(-1)?.name).toBe(manifest.schema.latestMigration)

    // 公開內容引用的衍生圖可由匿名取得（媒體與資料關聯正確）
    await t.http().get(`/media/${fixture.media.id}/w400`).expect(200)

    // 舊登入（備份前、備份後）都失效；未用連結撤銷、已用的保持原狀；auth_version 遞增
    await before.agent.get('/api/v1/auth/me').expect(401)
    await after.agent.get('/api/v1/auth/me').expect(401)
    expect(await t.prisma.adminSession.count()).toBe(0)
    const unused = await t.prisma.authToken.findUniqueOrThrow({ where: { id: fixture.unusedTokenId } })
    expect(unused.revokedAt).not.toBeNull()
    const used = await t.prisma.authToken.findUniqueOrThrow({ where: { id: fixture.usedTokenId } })
    expect(used.revokedAt).toBeNull()
    expect(used.usedAt).not.toBeNull()
    for (const user of await t.prisma.adminUser.findMany()) {
      expect(user.authVersion).toBe((versionsAtBackup.get(user.id) ?? 0) + 1)
    }
    expect(result.revokedLinks).toBe(1)
    expect(result.invalidatedLogins).toBe(2)

    // 重新登入可用
    const again = await loginAs(t, supervisor)
    await again.agent.get('/api/v1/auth/me').expect(200)

    // 維護紀錄：原備份、還原前安全備份、本次還原都在，且安全備份可用
    const runs = await t.prisma.maintenanceRun.findMany({ orderBy: { startedAt: 'asc' } })
    expect(runs.map((run) => [run.kind, run.status])).toEqual([
      ['BACKUP', 'SUCCEEDED'],
      ['RESTORE', 'SUCCEEDED'],
      ['BACKUP', 'SUCCEEDED'],
    ])
    expect(runs.find((run) => run.id === result.runId)?.manifestPath).toBe(`o02-full/${MANIFEST_FILE}`)
    await stat(join(backupRoot, result.safetyBackup.name, MANIFEST_FILE))
    // 列表依開始時間新到舊：安全備份、還原、原備份
    const listing = await again.agent.get('/api/v1/admin/maintenance/runs').expect(200)
    const items = readPath(listing.body, 'data')
    expect(Array.isArray(items) ? items.length : 0).toBe(3)
    expect(readPath(listing.body, 'data', '0')).toMatchObject({ kind: 'BACKUP', usable: true, backupName: result.safetyBackup.name })
    expect(readPath(listing.body, 'data', '1')).toMatchObject({ kind: 'RESTORE', status: 'SUCCEEDED', backupName: 'o02-full' })
    expect(readPath(listing.body, 'data', '2')).toMatchObject({ kind: 'BACKUP', usable: true, backupName: 'o02-full' })

    // 稽核：還原完成寫入維護類紀錄（主管可查）
    const audit = await again.agent.get('/api/v1/admin/audit-logs').query({ category: 'maintenance' }).expect(200)
    expect(readPath(audit.body, 'data', '0', 'action')).toBe('maintenance.restore_succeeded')
  })

  it('較舊的備份：還原計畫列出還原後要補套用的較新 migrations', { timeout: 120_000 }, async () => {
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const admin = await createAdminUser(t.prisma, { role: 'ADMIN' })
    await createOpsFixture(t.prisma, mediaRoot, { supervisorId: supervisor.id, adminId: admin.id })
    const backup = await t.app.get(BackupService).run({ output: 'o02-older', invocationCwd: backupRoot, initiatedBy: '整合測試' })

    // 把 manifest 改成「少最後一個 migration」（模擬舊版備份）；只檢查計畫，不實際覆寫
    const manifestPath = join(backup.absolutePath, MANIFEST_FILE)
    const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'))
    const schema = readPath(parsed, 'schema')
    const migrations = readPath(parsed, 'schema', 'migrations')
    if (typeof schema !== 'object' || schema === null || !Array.isArray(migrations) || migrations.length < 2) {
      throw new Error('需要至少兩個 migrations')
    }
    const older = migrations.slice(0, -1)
    Reflect.set(schema, 'migrations', older)
    Reflect.set(schema, 'latestMigration', older.at(-1))
    await writeFile(manifestPath, JSON.stringify(parsed))
    const plan = await t.app.get(RestoreService).prepare('o02-older', backupRoot)
    expect(plan.pendingMigrations).toEqual([migrations.at(-1)])
    await rm(backup.absolutePath, { recursive: true, force: true })
  })
})
