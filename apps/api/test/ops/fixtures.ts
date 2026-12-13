import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { Client } from 'pg'
import { expect } from 'vitest'
import type { PrismaService } from '../../src/database/prisma.service'
import type { MaintenanceRun } from '../../src/generated/prisma/client'
import { type BackupManifest, hashFile, MANIFEST_FILE, parseManifest } from '../../src/modules/ops/backup-manifest'
import { displayBackupPath, fromPosixRelative } from '../../src/modules/ops/backup-paths'
import { BackupService } from '../../src/modules/ops/backup.service'
import { isMaintenanceLockHeld } from '../../src/modules/ops/maintenance-lock'
import { listCodeMigrations } from '../../src/modules/ops/ops-database'
import { parseDatabaseTarget } from '../../src/modules/ops/postgres-tools'
import { RestoreError } from '../../src/modules/ops/restore.service'
import {
  createAdminUser,
  type CreatedAdminUser,
  type LoggedInAgent,
  loginAs,
  readPath,
  resetDatabase,
  type TestApp,
} from '../helpers'
import { resolveTestEnvironment } from '../support/test-environment'

// ops 整合測試的資料：預約、內容（含公開版本）、媒體資料列與實體檔案、引用、未使用的邀請連結

export interface MediaFixture {
  id: string
  originalKey: string
  variantKey: string
  originalSha256: string
  variantSha256: string
}

export interface OpsFixture {
  serviceEntryId: string
  publishedRevisionId: string
  bookingServiceId: string
  slotId: string
  appointmentId: string
  appointmentReference: string
  media: MediaFixture
  unusedTokenId: string
  usedTokenId: string
}

export function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

// 在 MEDIA_ROOT 建立一筆媒體的原檔與 w400 衍生圖（隨機內容，SHA-256 寫入資料庫）
export async function createMediaFixture(
  prisma: PrismaService,
  mediaRoot: string,
  options: { trashed?: boolean; writeFiles?: boolean } = {},
): Promise<MediaFixture> {
  const id = randomUUID()
  const shard = id.slice(0, 2)
  const originalKey = `originals/${shard}/${id}.jpg`
  const variantKey = `variants/${shard}/${id}/w400-${randomBytes(4).toString('hex')}.webp`
  const original = randomBytes(4096)
  const variant = randomBytes(1024)
  if (options.writeFiles ?? true) {
    await writeMediaFile(mediaRoot, originalKey, original)
    await writeMediaFile(mediaRoot, variantKey, variant)
  }
  await prisma.mediaAsset.create({
    data: {
      id,
      originalFilename: `photo-${id.slice(0, 8)}.jpg`,
      storageKey: originalKey,
      mime: 'image/jpeg',
      bytes: original.length,
      width: 1200,
      height: 800,
      sha256: sha256(original),
      title: '測試照片',
      status: 'READY',
      trashedAt: options.trashed ? new Date() : null,
      variants: {
        create: { variant: 'w400', storageKey: variantKey, width: 400, height: 267, mime: 'image/webp', bytes: variant.length },
      },
    },
  })
  return { id, originalKey, variantKey, originalSha256: sha256(original), variantSha256: sha256(variant) }
}

export async function writeMediaFile(mediaRoot: string, key: string, data: Buffer): Promise<void> {
  const path = join(mediaRoot, ...key.split('/'))
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, data)
}

export async function clearMediaRoot(mediaRoot: string): Promise<void> {
  await rm(mediaRoot, { recursive: true, force: true, maxRetries: 3 })
  await mkdir(join(mediaRoot, 'originals'), { recursive: true })
  await mkdir(join(mediaRoot, 'variants'), { recursive: true })
}

export async function listDirs(root: string, prefix: string): Promise<string[]> {
  try {
    return (await readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
      .map((entry) => entry.name)
  } catch (error) {
    if (error instanceof Error && Reflect.get(error, 'code') === 'ENOENT') return []
    throw error
  }
}

// 完整情境：已發布的服務內容（公開版本引用媒體）、可預約服務、時段、一筆預約與時間軸、邀請連結
export async function createOpsFixture(
  prisma: PrismaService,
  mediaRoot: string,
  users: { supervisorId: string; adminId: string },
): Promise<OpsFixture> {
  const media = await createMediaFixture(prisma, mediaRoot)
  const payload = {
    name: '安太歲',
    summary: '為新的一年祈求平安',
    image: { mediaId: media.id, alt: '安太歲法會', focalX: 0.5, focalY: 0.5 },
  }
  const entry = await prisma.contentEntry.create({
    data: { kind: 'SERVICE', slug: 'an-tai-sui', draftPayload: payload, draftVersion: 2 },
  })
  const revision = await prisma.contentRevision.create({
    data: { entryId: entry.id, revisionNo: 1, payload, source: 'PUBLISH', createdById: users.supervisorId },
  })
  await prisma.contentEntry.update({
    where: { id: entry.id },
    data: { publishedRevisionId: revision.id, firstPublishedAt: new Date() },
  })
  await prisma.contentMediaRef.createMany({
    data: [
      { entryId: entry.id, scope: 'DRAFT', fieldPath: 'image', mediaId: media.id },
      { entryId: entry.id, scope: 'REVISION', revisionId: revision.id, fieldPath: 'image', mediaId: media.id },
    ],
  })

  const service = await prisma.bookingService.create({
    data: { code: 'an-tai-sui', contentEntryId: entry.id, bookingEnabled: true },
  })
  const startsAt = new Date('2027-01-10T02:00:00Z')
  const endsAt = new Date('2027-01-10T03:00:00Z')
  const slot = await prisma.appointmentSlot.create({
    data: {
      startsAt,
      endsAt,
      capacity: 3,
      createdById: users.adminId,
      slotServices: { create: { serviceId: service.id } },
    },
  })
  const reference = `NTG-${randomBytes(3).toString('hex').toUpperCase()}`
  const appointment = await prisma.appointment.create({
    data: {
      reference,
      serviceId: service.id,
      slotId: slot.id,
      endSlotId: slot.id,
      participantName: '王小明',
      phoneNormalized: '0912345678',
      status: 'PENDING',
      serviceCodeSnapshot: service.code,
      serviceNameSnapshot: '安太歲',
      slotStartsAtSnapshot: startsAt,
      slotEndsAtSnapshot: endsAt,
      idempotencyKey: randomUUID(),
      requestHash: randomBytes(32).toString('hex'),
      createReceipt: { reference, status: 'PENDING' },
      slotHolds: { create: { slotId: slot.id } },
      logs: { create: { action: 'CREATED', toStatus: 'PENDING' } },
    },
  })

  const unused = await prisma.authToken.create({
    data: {
      userId: users.adminId,
      purpose: 'PASSWORD_RESET',
      tokenHash: randomBytes(32).toString('hex'),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    },
  })
  const used = await prisma.authToken.create({
    data: {
      userId: users.adminId,
      purpose: 'INVITE',
      tokenHash: randomBytes(32).toString('hex'),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      usedAt: new Date(),
      createdById: users.supervisorId,
    },
  })

  return {
    serviceEntryId: entry.id,
    publishedRevisionId: revision.id,
    bookingServiceId: service.id,
    slotId: slot.id,
    appointmentId: appointment.id,
    appointmentReference: reference,
    media,
    unusedTokenId: unused.id,
    usedTokenId: used.id,
  }
}

// ── 還原測試用工具 ──────────────────────────────────────────────

// 媒體目錄快照：相對 MEDIA_ROOT 的路徑（以 / 分隔）→ SHA-256；用來確認還原失敗後媒體完全沒變
export async function snapshotMedia(mediaRoot: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {}
  const walk = async (dir: string, prefix: string): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const relativePath = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (entry.isDirectory()) await walk(join(dir, entry.name), relativePath)
      else result[relativePath] = sha256(await readFile(join(dir, entry.name)))
    }
  }
  await walk(mediaRoot, '')
  return result
}

// 複製一份可用備份（BACKUP_ROOT 底下），讓各測試把副本改壞；回傳副本的絕對路徑
export async function copyBackup(backupRoot: string, from: string, to: string): Promise<string> {
  const destination = join(backupRoot, to)
  await cp(join(backupRoot, from), destination, { recursive: true })
  return destination
}

export async function readBackupManifest(backupDir: string): Promise<BackupManifest> {
  return parseManifest(await readFile(join(backupDir, MANIFEST_FILE), 'utf8'))
}

// 直接寫入 manifest（可以是格式錯誤的內容，模擬損壞或不相容的備份）
export async function writeBackupManifest(backupDir: string, manifest: unknown): Promise<void> {
  await writeFile(join(backupDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`)
}

// 依檔案目前內容重算 manifest 中該檔的 SHA-256 與大小：模擬「manifest 與檔案一致，但檔案本身無法正確還原」的備份
export async function refreshManifestFile(backupDir: string, relativePath: string): Promise<void> {
  const manifest = await readBackupManifest(backupDir)
  const digest = await hashFile(fromPosixRelative(backupDir, relativePath))
  await writeBackupManifest(backupDir, {
    ...manifest,
    files: manifest.files.map((file) => (file.path === relativePath ? { ...file, ...digest } : file)),
  })
}

// 維護鎖已釋放，而且測試庫沒有殘留的備份／還原專用連線（鎖連線、檢查連線、核對連線）
export async function expectMaintenanceIdle(prisma: PrismaService): Promise<void> {
  expect(await isMaintenanceLockHeld(prisma)).toBe(false)
  // 連線關閉後 pg_stat_activity 可能稍晚才更新，短暫輪詢
  await expect
    .poll(
      async () => {
        const rows = await prisma.$queryRaw<Array<{ count: number }>>`
          SELECT count(*)::int AS "count" FROM pg_stat_activity
          WHERE datname = current_database()
            AND (application_name LIKE 'nantiangong-restore%' OR application_name LIKE 'nantiangong-backup%')`
        return rows[0]?.count
      },
      { timeout: 5_000, interval: 100 },
    )
    .toBe(0)
}

// 同一台測試 PostgreSQL 上的額外資料庫：名稱為「目前測試庫名稱_後綴」，例如 nantiangong_test_restore_empty
export function scratchDatabaseName(suffix: string): string {
  const name = `${resolveTestEnvironment().databaseName}_${suffix}`
  if (!/^[a-z0-9_]{1,63}$/.test(name)) throw new Error(`測試資料庫名稱不合法：${name}`)
  return name
}

function scratchDatabaseUrl(name: string): string {
  const url = new URL(resolveTestEnvironment().databaseUrl)
  url.pathname = `/${name}`
  return url.toString()
}

async function withMaintenanceDatabase(task: (client: Client) => Promise<void>): Promise<void> {
  const client = new Client({ connectionString: resolveTestEnvironment().maintenanceUrl })
  await client.connect()
  try {
    await task(client)
  } finally {
    await client.end()
  }
}

// 建立（已存在就先刪除）額外資料庫並執行初始 SQL；回傳連線字串
export async function createScratchDatabase(suffix: string, setupSql?: string): Promise<string> {
  const name = scratchDatabaseName(suffix)
  await withMaintenanceDatabase(async (client) => {
    // 名稱已通過 [a-z0-9_] 驗證，可安全放入識別字
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
    await client.query(`CREATE DATABASE "${name}"`)
  })
  const url = scratchDatabaseUrl(name)
  if (setupSql !== undefined) {
    const client = new Client({ connectionString: url })
    await client.connect()
    try {
      await client.query(setupSql)
    } finally {
      await client.end()
    }
  }
  return url
}

export async function dropScratchDatabase(suffix: string): Promise<void> {
  const name = scratchDatabaseName(suffix)
  await withMaintenanceDatabase(async (client) => {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
  })
}

// Prisma 建立的 migrations 紀錄表（與 prisma migrate deploy 相同結構）
const PRISMA_MIGRATIONS_TABLE = `CREATE TABLE "_prisma_migrations" (
  "id" VARCHAR(36) PRIMARY KEY NOT NULL,
  "checksum" VARCHAR(64) NOT NULL,
  "finished_at" TIMESTAMPTZ,
  "migration_name" VARCHAR(255) NOT NULL,
  "logs" TEXT,
  "rolled_back_at" TIMESTAMPTZ,
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "applied_steps_count" INTEGER NOT NULL DEFAULT 0
)`

// 模擬舊版程式的資料庫：只依序套用指定的 migrations（與 prisma migrate deploy 相同的紀錄）。
// failedMigration：另外留下一筆「開始但未完成」的 migration 紀錄，之後 migrate deploy 會拒絕繼續（P3009）
export async function createDatabaseAtMigrations(
  suffix: string,
  repoRoot: string,
  migrations: readonly string[],
  options: { failedMigration?: string } = {},
): Promise<string> {
  const url = await createScratchDatabase(suffix, PRISMA_MIGRATIONS_TABLE)
  const client = new Client({ connectionString: url })
  await client.connect()
  try {
    for (const name of migrations) {
      const script = await readFile(join(repoRoot, 'apps', 'api', 'prisma', 'migrations', name, 'migration.sql'))
      await client.query(script.toString('utf8'))
      await client.query(
        'INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, applied_steps_count) VALUES ($1, $2, now(), $3, 1)',
        [randomUUID(), sha256(script), name],
      )
    }
    if (options.failedMigration !== undefined) {
      await client.query(
        'INSERT INTO "_prisma_migrations" (id, checksum, migration_name, logs) VALUES ($1, $2, $3, $4)',
        [randomUUID(), '0'.repeat(64), options.failedMigration, '測試：模擬套用到一半失敗的 migration'],
      )
    }
  } finally {
    await client.end()
  }
  return url
}

// ── 還原情境：備份之後目標又有變動，用來判斷還原有沒有覆寫 ─────────────────

// 備份後才放進 MEDIA_ROOT 的檔案（沒有資料庫紀錄）；媒體目錄被切換就會消失
export const AFTER_BACKUP_MEDIA = 'originals/zz/after-backup.jpg'

export interface RestoreScenario {
  backupName: string
  backupDir: string
  supervisor: CreatedAdminUser
  admin: CreatedAdminUser
  fixture: OpsFixture
  // 備份後才建立的帳號：資料庫被覆寫就會消失
  marker: CreatedAdminUser
  // 備份後的登入：還原成功（資料庫被覆寫）後應失效
  login: LoggedInAgent
  // 還原前的媒體目錄快照
  mediaBefore: Record<string, string>
}

// 清空測試庫與媒體 → 建立完整資料並備份到 backupName → 之後再新增帳號、登入與媒體檔
// beforeBackup：備份前再加入的資料（例如大量紀錄，讓匯入需要數秒）
export async function prepareRestoreScenario(
  t: TestApp,
  backupName: string,
  options: { beforeBackup?: () => Promise<void> } = {},
): Promise<RestoreScenario> {
  const mediaRoot = t.config.storage.mediaRoot
  await resetDatabase(t.prisma)
  await clearMediaRoot(mediaRoot)
  const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
  const admin = await createAdminUser(t.prisma, { role: 'ADMIN' })
  const fixture = await createOpsFixture(t.prisma, mediaRoot, { supervisorId: supervisor.id, adminId: admin.id })
  await options.beforeBackup?.()
  const backup = await t.app.get(BackupService).run({
    output: backupName,
    invocationCwd: t.config.storage.backupRoot,
    initiatedBy: '整合測試',
  })
  const marker = await createAdminUser(t.prisma, { role: 'ADMIN', displayName: '備份後建立' })
  const login = await loginAs(t, supervisor)
  await login.agent.get('/api/v1/auth/me').expect(200)
  await writeMediaFile(mediaRoot, AFTER_BACKUP_MEDIA, randomBytes(512))
  return {
    backupName,
    backupDir: backup.absolutePath,
    supervisor,
    admin,
    fixture,
    marker,
    login,
    mediaBefore: await snapshotMedia(mediaRoot),
  }
}

// 確認輸入：回傳測試庫名稱（依 TEST_DATABASE_NAME 而定，不寫死）
export function confirmTestDatabase(t: TestApp): () => Promise<string> {
  return async () => parseDatabaseTarget(t.config.database.url).database
}

// 還原沒有覆寫任何東西：備份後的帳號、預約、登入、未用連結、媒體檔案都和還原前相同；沒有暫存目錄；維護鎖已釋放
export async function expectNothingOverwritten(t: TestApp, scenario: RestoreScenario): Promise<void> {
  const mediaRoot = t.config.storage.mediaRoot
  expect(await t.prisma.adminUser.count({ where: { id: scenario.marker.id } })).toBe(1)
  expect(await t.prisma.appointment.count({ where: { id: scenario.fixture.appointmentId } })).toBe(1)
  await scenario.login.agent.get('/api/v1/auth/me').expect(200)
  const unused = await t.prisma.authToken.findUniqueOrThrow({ where: { id: scenario.fixture.unusedTokenId } })
  expect(unused.revokedAt).toBeNull()
  expect(await snapshotMedia(mediaRoot)).toEqual(scenario.mediaBefore)
  expect(await listDirs(mediaRoot, '.restore-staging-')).toEqual([])
  expect(await listDirs(mediaRoot, '.pre-restore-')).toEqual([])
  await expectMaintenanceIdle(t.prisma)
}

// 最近一次還原的維護紀錄
export async function latestRestoreRun(prisma: PrismaService): Promise<MaintenanceRun> {
  return prisma.maintenanceRun.findFirstOrThrow({ where: { kind: 'RESTORE' }, orderBy: { startedAt: 'desc' } })
}

// 失敗的還原紀錄：狀態 FAILED、有結束時間，結果記錄資料庫是否已被覆寫、還原前備份名稱與錯誤訊息
export function expectFailedRestoreRun(
  run: MaintenanceRun,
  expected: { databaseRestored: boolean; safetyBackup: boolean; error: string },
): void {
  expect(run.status).toBe('FAILED')
  expect(run.finishedAt).not.toBeNull()
  expect(readPath(run.result, 'databaseRestored')).toBe(expected.databaseRestored)
  const safetyName = readPath(run.result, 'safetyBackupName')
  if (expected.safetyBackup) expect(safetyName).toEqual(expect.stringMatching(/^pre-restore-/))
  else expect(safetyName).toBeNull()
  expect(String(readPath(run.result, 'error'))).toContain(expected.error)
  // 資料庫已被覆寫時，後台顯示的錯誤也要明說，並附上回到原狀的指令
  if (expected.databaseRestored) {
    expect(String(readPath(run.result, 'error'))).toContain('資料庫已被覆寫')
    expect(String(readPath(run.result, 'error'))).toContain('npm run restore -- --input ')
  }
}

// 資料庫已覆寫之後才失敗的錯誤：開頭明說資料庫已被覆寫、接著是失敗原因與媒體目錄狀態，
// 最後是還原前備份的位置與回到原狀的指令（指令放最後，方便整段複製）；維護紀錄記下同一段說明。
// 回傳還原前備份名稱與訊息中的路徑（相對專案根目錄，與 npm run restore 的用法相同）
export async function expectOverwrittenError(
  t: TestApp,
  error: unknown,
  expected: { backupName: string; reason: string; media: string },
): Promise<{ safetyName: string; safetyPath: string }> {
  expect(error).toBeInstanceOf(RestoreError)
  const message = error instanceof Error ? error.message : String(error)
  const run = await latestRestoreRun(t.prisma)
  const safetyName = String(readPath(run.result, 'safetyBackupName'))
  expect(safetyName).toMatch(/^pre-restore-/)
  const safetyPath = displayBackupPath(t.config.storage.repoRoot, t.config.storage.backupRoot, safetyName)
  const head = `資料庫已被覆寫為備份 ${expected.backupName} 的內容，但之後的步驟失敗：`
  const tail = `npm run restore -- --input ${safetyPath}`
  expect(message.slice(0, head.length)).toBe(head)
  expect(message).toContain(expected.reason)
  expect(message).toContain(`媒體目錄：${expected.media}`)
  expect(message).toContain(`還原前的備份在 ${safetyPath}`)
  expect(message.slice(-tail.length)).toBe(tail)
  expect(readPath(run.result, 'error')).toBe(message)
  return { safetyName, safetyPath }
}

// 取出被拒絕的錯誤（不是被拒絕就讓測試失敗）
export async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  const outcome = await promise.then(
    () => ({ rejected: false, error: undefined }),
    (error: unknown) => ({ rejected: true, error }),
  )
  expect(outcome.rejected, '預期還原失敗，實際成功').toBe(true)
  return outcome.error
}

// 測試庫若因模擬失敗而停在舊版 schema（或留下失敗的 migration 紀錄），重建成目前版本，避免影響之後的測試檔
export async function rebuildTestSchemaIfOutdated(databaseUrl: string, repoRoot: string): Promise<boolean> {
  const code = await listCodeMigrations(repoRoot)
  const client = new Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    const rows = await client.query<{ name: string; finished: boolean }>(
      `SELECT migration_name AS name, finished_at IS NOT NULL AND rolled_back_at IS NULL AS finished
       FROM "_prisma_migrations" ORDER BY migration_name`,
    )
    const applied = rows.rows.filter((row) => row.finished).map((row) => row.name)
    const unfinished = rows.rows.some((row) => !row.finished)
    if (!unfinished && applied.join('\n') === code.join('\n')) return false
    await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;')
  } finally {
    await client.end()
  }
  const apiDir = join(repoRoot, 'apps', 'api')
  const prismaCli = createRequire(join(apiDir, 'package.json')).resolve('prisma/build/index.js')
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
  })
  if (result.status !== 0) throw new Error(`重建測試庫 schema 失敗：\n${result.stdout}\n${result.stderr}`)
  return true
}

// 目前測試庫的 schema（不含 migrations 紀錄表）：欄位、索引、約束；用來確認還原前後結構完全相同
export async function schemaSnapshot(prisma: PrismaService): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ item: string }>>`
    SELECT 'column ' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '') AS item
      FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'
    UNION ALL
    SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
    UNION ALL
    SELECT 'constraint ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid)
      FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND conrelid <> '"_prisma_migrations"'::regclass
    ORDER BY 1`
  return rows.map((row) => row.item)
}

// 等容器內對測試庫的 psql（還原用）結束；還原程式被強制結束後，psql 仍會把收到的輸入處理完
export async function waitForPsqlToFinish(prisma: PrismaService, timeout = 120_000): Promise<void> {
  await expect
    .poll(
      async () => {
        const rows = await prisma.$queryRaw<Array<{ count: number }>>`
          SELECT count(*)::int AS "count" FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'psql'`
        return rows[0]?.count
      },
      { timeout, interval: 500 },
    )
    .toBe(0)
}
