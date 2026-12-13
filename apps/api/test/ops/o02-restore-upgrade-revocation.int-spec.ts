import { rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateSecureToken, sha256Hex } from '../../src/common/security/tokens'
import { loadAppConfig } from '../../src/config/app-config'
import type { AuthTokenPurpose } from '../../src/generated/prisma/enums'
import { AuditService } from '../../src/modules/audit/audit.service'
import { AccountTokensService } from '../../src/modules/auth/account-tokens.service'
import { BackupService } from '../../src/modules/ops/backup.service'
import { MaintenanceRunsService } from '../../src/modules/ops/maintenance-runs.service'
import { listCodeMigrations } from '../../src/modules/ops/ops-database'
import { parseDatabaseTarget } from '../../src/modules/ops/postgres-tools'
import { type RestorePlan, RestoreService } from '../../src/modules/ops/restore.service'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'
import { guestAgent, NEW_PASSWORD } from '../accounts/support'
import {
  AFTER_BACKUP_MEDIA,
  clearMediaRoot,
  confirmTestDatabase,
  createDatabaseAtMigrations,
  createOpsFixture,
  dropScratchDatabase,
  expectFailedRestoreRun,
  expectMaintenanceIdle,
  expectOverwrittenError,
  latestRestoreRun,
  listDirs,
  prepareRestoreScenario,
  rebuildTestSchemaIfOutdated,
  rejectionOf,
  schemaSnapshot,
  snapshotMedia,
} from './fixtures'

// O02 補充：
// - 還原成功後，每一種連結狀態的處理（未用→撤銷、已用／已撤銷→不動、備份後才發出→不存在），並以實際 API 確認失效
// - 舊版程式的備份：還原後自動補套用較新的 migrations；補套用失敗時不標示成功，且能用還原前備份回到原狀
describe('O02 還原：撤銷登入與連結、舊版備份升級', () => {
  let t: TestApp
  let backupRoot: string
  let repoRoot: string

  beforeAll(async () => {
    t = await createTestApp()
    backupRoot = t.config.storage.backupRoot
    repoRoot = t.config.storage.repoRoot
  })

  afterAll(async () => {
    await t.close()
    await dropScratchDatabase('old')
    await dropScratchDatabase('oldfailed')
    // 模擬失敗若中途出錯，測試庫可能停在舊版 schema；重建，避免影響之後的測試檔
    await rebuildTestSchemaIfOutdated(t.config.database.url, repoRoot)
  })

  function restore(
    input: string,
    confirm: (plan: RestorePlan) => Promise<string> = confirmTestDatabase(t),
    onProgress?: (message: string) => void,
  ) {
    return t.app.get(RestoreService).run({
      input,
      invocationCwd: backupRoot,
      initiatedBy: '整合測試',
      confirmTarget: confirm,
      onProgress: (event) => onProgress?.(event.message),
    })
  }

  async function migrationState(): Promise<{ applied: string[]; unfinished: number }> {
    const applied = await t.prisma.$queryRaw<Array<{ name: string }>>`
      SELECT migration_name AS name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1`
    const unfinished = await t.prisma.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS "count" FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`
    return { applied: applied.map((row) => row.name), unfinished: unfinished[0]?.count ?? -1 }
  }

  // 以舊版 schema 的資料庫建立備份（模擬舊版程式做的備份）；維護紀錄仍寫在測試庫
  async function backupFromOldDatabase(databaseUrl: string, output: string) {
    const oldBackups = new BackupService(loadAppConfig({ DATABASE_URL: databaseUrl }), t.app.get(MaintenanceRunsService), t.app.get(AuditService))
    return oldBackups.createLocked({ dir: oldBackups.resolveOutput(output, backupRoot), initiatedBy: '整合測試（舊版資料庫）' })
  }

  it('還原成功後：所有登入失效，未使用的邀請與重設連結無法再用；已使用、已撤銷的連結保持原狀', { timeout: 120_000 }, async () => {
    await resetDatabase(t.prisma)
    await clearMediaRoot(t.config.storage.mediaRoot)
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const admin = await createAdminUser(t.prisma, { role: 'ADMIN' })
    const invitee = await createAdminUser(t.prisma, { role: 'ADMIN', status: 'INVITED', password: null })
    const tokens = t.app.get(AccountTokensService)
    const issue = async (userId: string, purpose: AuthTokenPurpose, extra: { expiresAt?: Date; usedAt?: Date; revokedAt?: Date } = {}) => {
      const token = generateSecureToken()
      const row = await t.prisma.authToken.create({
        data: { userId, purpose, tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + 60 * 60 * 1000), ...extra },
      })
      return { token, id: row.id }
    }
    const invite = await issue(invitee.id, 'INVITE')
    const reset = await issue(admin.id, 'PASSWORD_RESET')
    const expired = await issue(admin.id, 'PASSWORD_RESET', { expiresAt: new Date(Date.now() - 60_000) })
    const revokedAt = new Date('2026-01-02T03:04:05.000Z')
    const revoked = await issue(admin.id, 'INVITE', { revokedAt })
    const usedAt = new Date('2026-02-03T04:05:06.000Z')
    const used = await issue(invitee.id, 'INVITE', { usedAt })
    // 備份當下這兩個連結都還能用
    expect(await tokens.findValid(invite.token, 'INVITE')).not.toBeNull()
    expect(await tokens.findValid(reset.token, 'PASSWORD_RESET')).not.toBeNull()
    const beforeBackup = await loginAs(t, supervisor)
    const versions = new Map((await t.prisma.adminUser.findMany()).map((user) => [user.id, user.authVersion]))

    await t.app.get(BackupService).run({ output: 'revoke-all', invocationCwd: backupRoot, initiatedBy: '整合測試' })
    // 備份後才發生：新的登入與新的重設連結
    const afterBackup = await loginAs(t, admin)
    const lateReset = await issue(supervisor.id, 'PASSWORD_RESET')
    expect(await tokens.findValid(lateReset.token, 'PASSWORD_RESET')).not.toBeNull()

    // 確認輸入前後的空白與換行會被忽略
    const database = parseDatabaseTarget(t.config.database.url).database
    const result = await restore('revoke-all', async () => `  ${database}\n`)

    // 登入：備份前、備份後的登入都失效
    await beforeBackup.agent.get('/api/v1/auth/me').expect(401)
    await afterBackup.agent.get('/api/v1/auth/me').expect(401)
    expect(await t.prisma.adminSession.count()).toBe(0)
    expect(result.invalidatedLogins).toBe(2)
    for (const user of await t.prisma.adminUser.findMany()) expect(user.authVersion).toBe((versions.get(user.id) ?? 0) + 1)
    expect(result.usersInvalidated).toBe(3)

    // 連結：未使用的（含已過期）在還原時撤銷；已撤銷、已使用的保持原本的時間
    const rows = new Map((await t.prisma.authToken.findMany()).map((row) => [row.id, row]))
    for (const id of [invite.id, reset.id, expired.id]) expect(rows.get(id)?.revokedAt, id).toBeInstanceOf(Date)
    expect(rows.get(revoked.id)?.revokedAt?.toISOString()).toBe(revokedAt.toISOString())
    expect(rows.get(used.id)?.revokedAt).toBeNull()
    expect(rows.get(used.id)?.usedAt?.toISOString()).toBe(usedAt.toISOString())
    // 備份後才發出的連結不在備份內：還原後整筆不存在
    expect(rows.has(lateReset.id)).toBe(false)
    expect(result.revokedLinks).toBe(3)

    // 以實際 API 確認：信裡的連結都不能再用
    expect(await tokens.findValid(invite.token, 'INVITE')).toBeNull()
    expect(await tokens.findValid(reset.token, 'PASSWORD_RESET')).toBeNull()
    expect(await tokens.findValid(lateReset.token, 'PASSWORD_RESET')).toBeNull()
    const accepted = await (await guestAgent(t)).post('/api/v1/auth/accept-invite').send({ token: invite.token, newPassword: NEW_PASSWORD })
    expect(accepted.status).toBe(400)
    expect(errorCode(accepted.body)).toBe('TOKEN_INVALID')
    const resetResponse = await (await guestAgent(t)).post('/api/v1/auth/reset-password').send({ token: reset.token, newPassword: NEW_PASSWORD })
    expect(resetResponse.status).toBe(400)
    expect(errorCode(resetResponse.body)).toBe('TOKEN_INVALID')
    expect((await t.prisma.adminUser.findUniqueOrThrow({ where: { id: invitee.id } })).status).toBe('INVITED')

    // 帳號用原本的密碼重新登入即可
    const again = await loginAs(t, supervisor)
    await again.agent.get('/api/v1/auth/me').expect(200)
    await expectMaintenanceIdle(t.prisma)
  })

  it('還原別的環境做的備份：建立該備份的紀錄顯示成功且可用，快照當下仍在執行的作業標為中斷', { timeout: 120_000 }, async () => {
    await resetDatabase(t.prisma)
    await clearMediaRoot(t.config.storage.mediaRoot)
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    // 備份當下有一個素材匯入正在進行
    const importing = await t.prisma.maintenanceRun.create({ data: { kind: 'MEDIA_IMPORT', status: 'RUNNING', initiatedBy: '整合測試' } })
    const backup = await t.app.get(BackupService).run({ output: 'cross-env', invocationCwd: backupRoot, initiatedBy: '整合測試' })
    // 模擬另一個環境：目標資料庫沒有這些維護紀錄
    await t.prisma.maintenanceRun.deleteMany()

    const result = await restore('cross-env')

    // 快照裡建立備份的作業仍是「執行中」；還原後依 manifest 改為成功，時間為備份完成時間
    const backupRun = await t.prisma.maintenanceRun.findUniqueOrThrow({ where: { id: backup.runId } })
    expect(backupRun).toMatchObject({ kind: 'BACKUP', status: 'SUCCEEDED', manifestPath: 'cross-env/manifest.json' })
    expect(backupRun.finishedAt?.toISOString()).toBe(backup.manifest.createdAt)
    // 快照當下仍在進行、結果未知的作業：標為失敗並說明原因
    const importRun = await t.prisma.maintenanceRun.findUniqueOrThrow({ where: { id: importing.id } })
    expect(importRun.status).toBe('FAILED')
    expect(String(readPath(importRun.result, 'error'))).toContain('結果未知')
    // 本次還原與還原前備份的紀錄也都在
    expect((await t.prisma.maintenanceRun.findUniqueOrThrow({ where: { id: result.runId } })).status).toBe('SUCCEEDED')
    expect((await t.prisma.maintenanceRun.findUniqueOrThrow({ where: { id: result.safetyBackup.runId } })).status).toBe('SUCCEEDED')
    expect(await t.prisma.maintenanceRun.count({ where: { status: 'RUNNING' } })).toBe(0)

    // 後台列表：該備份可用
    const { agent } = await loginAs(t, supervisor)
    const listing = await agent.get('/api/v1/admin/maintenance/runs').query({ kind: 'BACKUP' }).expect(200)
    const items = readPath(listing.body, 'data')
    const listed = Array.isArray(items) ? items.find((item: unknown) => readPath(item, 'id') === backup.runId) : undefined
    expect(listed).toMatchObject({ status: 'SUCCEEDED', usable: true, backupName: 'cross-env' })
    await expectMaintenanceIdle(t.prisma)
  })

  it('目標的媒體目錄不存在（例如新電腦）也能還原；目標原本就缺的檔案，還原前備份照實記錄，還原它時不會因此失敗', { timeout: 180_000 }, async () => {
    const mediaRoot = t.config.storage.mediaRoot
    await resetDatabase(t.prisma)
    await clearMediaRoot(mediaRoot)
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const admin = await createAdminUser(t.prisma, { role: 'ADMIN' })
    const fixture = await createOpsFixture(t.prisma, mediaRoot, { supervisorId: supervisor.id, adminId: admin.id })
    await t.app.get(BackupService).run({ output: 'fresh-env', invocationCwd: backupRoot, initiatedBy: '整合測試' })

    // 整個媒體目錄不見了：資料庫仍記錄這張照片，但檔案都不存在
    await rm(mediaRoot, { recursive: true, force: true })
    const first = await restore('fresh-env')
    expect(await snapshotMedia(mediaRoot)).toEqual({
      [fixture.media.originalKey]: fixture.media.originalSha256,
      [fixture.media.variantKey]: fixture.media.variantSha256,
    })
    expect(await listDirs(mediaRoot, '.pre-restore-')).toEqual([])
    // 還原前備份照實記錄目標當時缺少的檔案
    const safety = first.safetyBackup.manifest
    expect([...safety.media.missing].sort()).toEqual([fixture.media.originalKey, fixture.media.variantKey].sort())
    expect(safety.files.map((file) => file.path)).toEqual(['database.dump'])

    // 還原這份還原前備份：回到「有紀錄、缺檔案」的原狀，不視為錯誤
    await delay(1_100)
    const second = await restore(first.safetyBackup.name)
    expect(second.media).toEqual({ originals: 1, variants: 1 })
    expect(await snapshotMedia(mediaRoot)).toEqual({})
    expect(await t.prisma.mediaAsset.count({ where: { id: fixture.media.id } })).toBe(1)
    expect((await latestRestoreRun(t.prisma)).status).toBe('SUCCEEDED')
    await expectMaintenanceIdle(t.prisma)
  })

  it('舊版程式的備份（少最新的 migration）：還原後自動補套用，schema 與目前程式完全一致', { timeout: 180_000 }, async () => {
    await resetDatabase(t.prisma)
    await clearMediaRoot(t.config.storage.mediaRoot)
    const code = await listCodeMigrations(repoRoot)
    const older = code.slice(0, -1)
    const latest = code.at(-1)
    expect(older.length).toBeGreaterThan(0)
    const schemaBefore = await schemaSnapshot(t.prisma)

    const oldUrl = await createDatabaseAtMigrations('old', repoRoot, older)
    const backup = await backupFromOldDatabase(oldUrl, 'upgrade-old')
    expect(backup.manifest.schema.migrations).toEqual(older)
    const marker = await createAdminUser(t.prisma, { displayName: '還原前建立' })

    const messages: string[] = []
    const result = await restore(
      'upgrade-old',
      async (plan) => {
        expect(plan.pendingMigrations).toEqual([latest])
        return parseDatabaseTarget(t.config.database.url).database
      },
      (message) => messages.push(message),
    )
    expect(result.appliedMigrations).toEqual([latest])
    expect(messages).toContain('補套用 1 個較新的 migrations')

    // migrations 全部套用、沒有失敗紀錄；schema 與還原前（目前程式版本）完全相同
    expect(await migrationState()).toEqual({ applied: code, unfinished: 0 })
    expect(await schemaSnapshot(t.prisma)).toEqual(schemaBefore)
    expect(await t.prisma.adminUser.count({ where: { id: marker.id } })).toBe(0)
    const run = await latestRestoreRun(t.prisma)
    expect(run.status).toBe('SUCCEEDED')
    expect(readPath(run.result, 'appliedMigrations')).toEqual([latest])

    // 升級後 API 正常運作
    const user = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(t, user)
    await agent.get('/api/v1/admin/maintenance/runs').expect(200)
    await expectMaintenanceIdle(t.prisma)
  })

  it('補套用 migrations 失敗：錯誤說明資料庫已被覆寫並附上回到原狀的指令、紀錄標示資料庫已還原；用還原前的自動備份可以回到原狀', { timeout: 240_000 }, async () => {
    const scenario = await prepareRestoreScenario(t, 'upgrade-fail-live')
    const code = await listCodeMigrations(repoRoot)
    const older = code.slice(0, -1)
    // 舊資料庫留有一筆「開始但未完成」的最新 migration：之後 migrate deploy 會拒絕繼續
    const oldUrl = await createDatabaseAtMigrations('oldfailed', repoRoot, older, { failedMigration: code.at(-1) })
    const backup = await backupFromOldDatabase(oldUrl, 'upgrade-failed')
    expect(backup.manifest.schema.migrations).toEqual(older)

    const error = await rejectionOf(restore('upgrade-failed'))
    await expectOverwrittenError(t, error, {
      backupName: 'upgrade-failed',
      reason: '補套用 migrations 失敗',
      media: '已換成備份的內容',
    })

    // 資料庫已換成舊備份（停在舊版 schema），維護紀錄如實標示
    expect(await t.prisma.adminUser.count({ where: { id: scenario.marker.id } })).toBe(0)
    expect((await migrationState()).unfinished).toBe(1)
    const run = await latestRestoreRun(t.prisma)
    expectFailedRestoreRun(run, { databaseRestored: true, safetyBackup: true, error: '補套用 migrations 失敗' })
    expect(await listDirs(t.config.storage.mediaRoot, '.restore-staging-')).toEqual([])
    await expectMaintenanceIdle(t.prisma)

    // 用還原前的自動備份回到原狀：資料、媒體、migrations 都回來
    // （還原前備份以秒命名，先等過這一秒，避免與本次的還原前備份撞名）
    await delay(1_100)
    const safetyName = String(readPath(run.result, 'safetyBackupName'))
    const recovered = await restore(safetyName)
    expect(recovered.appliedMigrations).toEqual([])
    expect(await migrationState()).toEqual({ applied: code, unfinished: 0 })
    expect(await t.prisma.adminUser.count({ where: { id: scenario.marker.id } })).toBe(1)
    expect(await t.prisma.appointment.count({ where: { id: scenario.fixture.appointmentId } })).toBe(1)
    const { [AFTER_BACKUP_MEDIA]: orphan, ...referenced } = scenario.mediaBefore
    expect(orphan).toBeDefined()
    expect(await snapshotMedia(t.config.storage.mediaRoot)).toEqual(referenced)
    const again = await loginAs(t, scenario.supervisor)
    await again.agent.get('/api/v1/auth/me').expect(200)
    await expectMaintenanceIdle(t.prisma)
  })
})
