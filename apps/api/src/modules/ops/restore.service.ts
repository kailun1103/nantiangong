import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Injectable, Logger } from '@nestjs/common'
import { AppConfig } from '../../config/app-config'
import { PrismaService } from '../../database/prisma.service'
import { type MaintenanceRun, Prisma } from '../../generated/prisma/client'
import { sanitizeAuditChanges } from '../audit/audit-sanitizer'
import { AuditService } from '../audit/audit.service'
import {
  type BackupManifest,
  copyFileWithHash,
  DATABASE_DUMP_FILE,
  describeIssues,
  INCOMPLETE_MARKER,
  isNotFound,
  MANIFEST_FILE,
  ManifestError,
  MEDIA_DIR,
  parseManifest,
  verifyManifestFiles,
} from './backup-manifest'
import {
  BackupPathError,
  defaultBackupName,
  displayBackupPath,
  fromPosixRelative,
  mediaRelativePath,
  resolveBackupDir,
  type ResolvedBackupDir,
} from './backup-paths'
import { type BackupResult, BackupService, type ProgressHandler } from './backup.service'
import { acquireMaintenanceSessionLock, releaseMaintenanceSessionLock } from './maintenance-lock'
import { errorMessageOf, MaintenanceRunsService, manifestPathFor } from './maintenance-runs.service'
import { COUNTED_TABLES, listCodeMigrations, openMaintenanceClient, readAppInfo, readTableCounts, tableExists } from './ops-database'
import {
  type DatabaseTarget,
  describeTarget,
  parseDatabaseTarget,
  type PostgresContainer,
  PostgresToolError,
  resolvePostgresContainer,
  restoreDatabase,
} from './postgres-tools'

// 還原在覆寫前就拒絕的情況（錯誤目標、損壞 manifest、版本不相容…）；拋出時目標資料與媒體都未變更
export class RestoreRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RestoreRefusedError'
  }
}

export class RestoreError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'RestoreError'
  }
}

export interface RestorePlan {
  dir: ResolvedBackupDir
  displayPath: string
  manifest: BackupManifest
  target: DatabaseTarget
  targetLabel: string
  container: PostgresContainer
  mediaRoot: string
  // 備份之後程式新增、還原後要補套用的 migrations
  pendingMigrations: string[]
  // 目前連到目標資料庫的其他連線數（例如仍在執行的 API）
  otherConnections: number
}

export interface RestoreOptions {
  input: string
  invocationCwd: string
  initiatedBy: string
  // 顯示目標並取得確認：回傳使用者輸入（或自動化旗標指定）的目標資料庫名稱，必須與目標完全相同
  confirmTarget: (plan: RestorePlan) => Promise<string>
  onProgress?: ProgressHandler
}

export interface RestoreResult {
  runId: string
  backupName: string
  safetyBackup: BackupResult
  durationMs: number
  appliedMigrations: string[]
  invalidatedLogins: number
  revokedLinks: number
  usersInvalidated: number
  media: { originals: number; variants: number }
}

const MEDIA_SUBDIRS = ['originals', 'variants'] as const

// 還原交易：先清空 public schema，再載入 dump；最後在同一交易內撤銷所有登入與未使用的連結
const RESTORE_PRELUDE = ["SET lock_timeout = '30s';", 'DROP SCHEMA IF EXISTS public CASCADE;', 'CREATE SCHEMA public;'].join(
  '\n',
)
const RESTORE_POSTLUDE = [
  "SELECT 'NTG_USERS=' || count(*) FROM public.admin_users;",
  "SELECT 'NTG_LINKS=' || count(*) FROM public.auth_tokens WHERE used_at IS NULL AND revoked_at IS NULL;",
  'DELETE FROM public.admin_sessions;',
  'UPDATE public.auth_tokens SET revoked_at = now() WHERE used_at IS NULL AND revoked_at IS NULL;',
  'UPDATE public.admin_users SET auth_version = auth_version + 1;',
].join('\n')

type CarriedRun = MaintenanceRun

// 還原：驗證 manifest 與每個檔案、版本相容、目標為本機 Compose 資料庫並經明確確認 →
// 先備份目標現況 → 以單一交易還原資料庫（同時撤銷登入與未用連結）→ 切換媒體目錄 → 核對資料與媒體關聯。
@Injectable()
export class RestoreService {
  private readonly logger = new Logger(RestoreService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly runs: MaintenanceRunsService,
    private readonly backups: BackupService,
    private readonly audit: AuditService,
  ) {}

  // 覆寫前的所有檢查；任何問題都丟 RestoreRefusedError
  async prepare(input: string, invocationCwd: string): Promise<RestorePlan> {
    let dir: ResolvedBackupDir
    try {
      dir = resolveBackupDir(this.config.storage.backupRoot, input, invocationCwd)
    } catch (error) {
      if (error instanceof BackupPathError) throw new RestoreRefusedError(error.message)
      throw error
    }
    if (!(await isDirectory(dir.absolute))) throw new RestoreRefusedError(`找不到備份資料夾：${dir.absolute}`)
    if (await pathExists(join(dir.absolute, INCOMPLETE_MARKER))) {
      throw new RestoreRefusedError('此備份未完成或已失敗（有 INCOMPLETE 標記），不可用於還原')
    }

    let manifest: BackupManifest
    try {
      manifest = parseManifest(await readFile(join(dir.absolute, MANIFEST_FILE), 'utf8'))
    } catch (error) {
      if (isNotFound(error)) throw new RestoreRefusedError('備份資料夾缺少 manifest.json，不是可用備份')
      if (error instanceof ManifestError) throw new RestoreRefusedError(`manifest 無效：${error.message}`)
      throw error
    }
    const issues = await verifyManifestFiles((path) => fromPosixRelative(dir.absolute, path), manifest.files)
    if (issues.length > 0) throw new RestoreRefusedError(`備份檔案與 manifest 不符：${describeIssues(issues)}`)

    const pendingMigrations = await this.checkCompatibility(manifest)

    const target = parseDatabaseTarget(this.config.database.url)
    let container: PostgresContainer
    try {
      container = await resolvePostgresContainer(target, this.config.storage.repoRoot)
    } catch (error) {
      if (error instanceof PostgresToolError) throw new RestoreRefusedError(`目標不是可還原的本機環境：${error.message}`)
      throw error
    }

    const client = await openMaintenanceClient(this.config.database.url, 'nantiangong-restore-check')
    let otherConnections: number
    try {
      if (!(await tableExists(client, 'maintenance_runs'))) {
        throw new RestoreRefusedError('目標資料庫尚未建立資料表，請先執行 npm run db:migrate 後再還原')
      }
      const activity = await client.query<{ count: string }>(
        'SELECT count(*)::text AS count FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()',
      )
      otherConnections = Number(activity.rows[0]?.count ?? '0')
    } finally {
      await client.end()
    }

    return {
      dir,
      displayPath: displayBackupPath(this.config.storage.repoRoot, this.config.storage.backupRoot, dir.name),
      manifest,
      target,
      targetLabel: `${describeTarget(target)}（Compose 服務 ${container.service}）`,
      container,
      mediaRoot: this.config.storage.mediaRoot,
      pendingMigrations,
      otherConnections,
    }
  }

  async run(options: RestoreOptions): Promise<RestoreResult> {
    const startedAt = Date.now()
    const plan = await this.prepare(options.input, options.invocationCwd)
    const typed = (await options.confirmTarget(plan)).trim()
    if (typed !== plan.target.database) {
      throw new RestoreRefusedError(`輸入的資料庫名稱「${typed}」與目標「${plan.target.database}」不符，未做任何變更`)
    }

    const lockClient = await openMaintenanceClient(this.config.database.url, 'nantiangong-restore-lock')
    try {
      await options.onProgress?.({ stage: 'lock', message: '取得維護鎖' })
      await acquireMaintenanceSessionLock(lockClient)
      try {
        return await this.restoreLocked(plan, options, startedAt)
      } finally {
        await releaseMaintenanceSessionLock(lockClient)
      }
    } finally {
      await lockClient.end()
    }
  }

  private async restoreLocked(plan: RestorePlan, options: RestoreOptions, startedAt: number): Promise<RestoreResult> {
    const runId = await this.runs.start('RESTORE', options.initiatedBy)
    const stagingDir = join(plan.mediaRoot, `.restore-staging-${runId}`)
    const state: { carried: CarriedRun[] | null; databaseRestored: boolean; carriedOver: boolean; safety: BackupResult | null } = {
      carried: null,
      databaseRestored: false,
      carriedOver: false,
      safety: null,
    }
    try {
      await options.onProgress?.({ stage: 'snapshot', message: '還原前先備份目標現況' })
      const safetyDir = resolveBackupDir(
        this.config.storage.backupRoot,
        defaultBackupName('pre-restore'),
        this.config.storage.backupRoot,
      )
      state.safety = await this.backups.createLocked({
        dir: safetyDir,
        initiatedBy: `${options.initiatedBy}（還原前自動備份）`,
        tolerateMediaProblems: true,
      })

      await options.onProgress?.({ stage: 'media', message: '準備媒體檔案（複製並校驗）' })
      await this.stageMedia(plan, stagingDir)

      state.carried = await this.prisma.maintenanceRun.findMany()
      const invalidatedLogins = await this.prisma.adminSession.count()

      await options.onProgress?.({ stage: 'snapshot', message: `還原資料庫（${plan.target.database}，單一交易）` })
      const statLines = await restoreDatabase(plan.container, plan.target, join(plan.dir.absolute, DATABASE_DUMP_FILE), {
        before: RESTORE_PRELUDE,
        after: RESTORE_POSTLUDE,
      })
      state.databaseRestored = true
      const stats = parseStats(statLines)
      await this.verifyCounts(plan.manifest)

      await options.onProgress?.({ stage: 'media', message: '切換媒體目錄' })
      await swapMediaDirectories(plan.mediaRoot, stagingDir, runId, state.safety.displayPath)

      let appliedMigrations: string[] = []
      if (plan.pendingMigrations.length > 0) {
        await options.onProgress?.({ stage: 'verify', message: `補套用 ${plan.pendingMigrations.length} 個較新的 migrations` })
        await runMigrateDeploy(this.config.storage.repoRoot, this.config.database.url)
        appliedMigrations = plan.pendingMigrations
      }

      await this.carryOverRuns(state.carried, plan)
      state.carriedOver = true

      await options.onProgress?.({ stage: 'verify', message: '核對資料與媒體關聯' })
      const media = await this.verifyRelations(plan.manifest)

      const durationMs = Date.now() - startedAt
      const summary = {
        backupName: plan.dir.name,
        safetyBackupName: state.safety.name,
        sourceDatabase: plan.manifest.database.sourceDatabase,
        backupCreatedAt: plan.manifest.createdAt,
        latestMigration: plan.manifest.schema.latestMigration,
        appliedMigrations,
        invalidatedLogins,
        revokedLinks: stats.links,
        usersInvalidated: stats.users,
        mediaOriginals: media.originals,
        mediaVariants: media.variants,
        counts: plan.manifest.database.counts,
        durationMs,
      }
      await this.runs.succeed(runId, summary, manifestPathFor(plan.dir.name))
      await this.audit.record({
        actorId: null,
        resourceType: 'maintenance_run',
        resourceId: runId,
        action: 'maintenance.restore_succeeded',
        changes: { backupName: plan.dir.name, safetyBackupName: state.safety.name, latestMigration: plan.manifest.schema.latestMigration },
      })
      await options.onProgress?.({ stage: 'done', message: `還原完成：${plan.dir.name}` })
      return {
        runId,
        backupName: plan.dir.name,
        safetyBackup: state.safety,
        durationMs,
        appliedMigrations,
        invalidatedLogins,
        revokedLinks: stats.links,
        usersInvalidated: stats.users,
        media,
      }
    } catch (error) {
      await rm(stagingDir, { recursive: true, force: true, maxRetries: 3 }).catch((cleanupError: unknown) => {
        this.logger.warn(`無法刪除媒體暫存目錄 ${stagingDir}：${errorMessageOf(cleanupError)}`)
      })
      await this.recordFailure(runId, error, plan, state)
      if (state.databaseRestored && !(error instanceof RestoreError)) {
        throw new RestoreError(
          `資料庫已還原，但後續步驟失敗：${errorMessageOf(error)}。還原前的備份在 ${state.safety?.displayPath ?? '（未建立）'}`,
          { cause: error },
        )
      }
      throw error
    }
  }

  // 版本相容：manifest 的 migrations 必須是目前程式 migrations 的前段；回傳還原後要補套用的 migrations
  private async checkCompatibility(manifest: BackupManifest): Promise<string[]> {
    const app = await readAppInfo(this.config.storage.repoRoot)
    if (manifest.app.name !== app.name) {
      throw new RestoreRefusedError(`備份來自不同的應用程式（${manifest.app.name}），目前為 ${app.name}`)
    }
    const code = await listCodeMigrations(this.config.storage.repoRoot)
    const backup = manifest.schema.migrations
    const unknown = backup.filter((name) => !code.includes(name))
    if (unknown.length > 0) {
      throw new RestoreRefusedError(`備份的資料庫版本比目前程式新（未知 migration：${unknown.join('、')}），請先更新程式`)
    }
    if (backup.some((name, index) => code[index] !== name)) {
      throw new RestoreRefusedError('備份的 migrations 順序與目前程式不一致，無法安全還原')
    }
    if (backup.length === 0) throw new RestoreRefusedError('備份不含任何已套用的 migration，無法判斷資料庫版本')
    return code.slice(backup.length)
  }

  // 把備份的媒體複製到 MEDIA_ROOT 內的暫存目錄並逐檔校驗；此時尚未覆寫任何現有資料
  private async stageMedia(plan: RestorePlan, stagingDir: string): Promise<void> {
    await rm(stagingDir, { recursive: true, force: true })
    await mkdir(stagingDir, { recursive: true })
    for (const sub of MEDIA_SUBDIRS) await mkdir(join(stagingDir, sub), { recursive: true })
    const prefix = `${MEDIA_DIR}/`
    for (const file of plan.manifest.files) {
      if (!file.path.startsWith(prefix)) continue
      const relativePath = file.path.slice(prefix.length)
      const sub = relativePath.split('/')[0]
      if (sub !== 'originals' && sub !== 'variants') {
        throw new RestoreRefusedError(`manifest 的媒體路徑不在 originals／variants 內：${file.path}`)
      }
      const destination = fromPosixRelative(stagingDir, relativePath)
      await mkdir(dirname(destination), { recursive: true })
      const digest = await copyFileWithHash(fromPosixRelative(plan.dir.absolute, file.path), destination)
      if (digest.sha256 !== file.sha256 || digest.bytes !== file.bytes) {
        throw new RestoreRefusedError(`媒體檔案在校驗後被改動：${file.path}`)
      }
    }
  }

  // 還原後立即核對主要資料表筆數與 manifest 相同
  private async verifyCounts(manifest: BackupManifest): Promise<void> {
    const client = await openMaintenanceClient(this.config.database.url, 'nantiangong-restore-verify')
    try {
      const counts = await readTableCounts(client)
      const mismatched = COUNTED_TABLES.filter(
        (table) => manifest.database.counts[table] !== undefined && counts[table] !== manifest.database.counts[table],
      )
      if (mismatched.length > 0) {
        throw new RestoreError(
          `還原後資料筆數與備份不符：${mismatched.map((table) => `${table}（備份 ${manifest.database.counts[table]}、還原 ${counts[table] ?? '無'}）`).join('、')}`,
        )
      }
    } finally {
      await client.end()
    }
  }

  // 維護紀錄延續：還原前的紀錄（含本次還原與安全備份）寫回；快照中仍為執行中的紀錄依實際結果修正
  private async carryOverRuns(carried: readonly CarriedRun[], plan: RestorePlan): Promise<void> {
    const userIds = new Set((await this.prisma.adminUser.findMany({ select: { id: true } })).map((user) => user.id))
    const carriedIds = carried.map((run) => run.id)
    await this.prisma.$transaction(async (tx) => {
      for (const run of carried) {
        const data = {
          kind: run.kind,
          status: run.status,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
          result: sanitizeAuditChanges(run.result) ?? Prisma.DbNull,
          manifestPath: run.manifestPath,
          initiatedBy: run.initiatedBy,
          initiatedById: run.initiatedById !== null && userIds.has(run.initiatedById) ? run.initiatedById : null,
        }
        await tx.maintenanceRun.upsert({ where: { id: run.id }, create: { id: run.id, ...data }, update: data })
      }
      // 建立此備份的作業在快照當下仍為執行中；manifest 存在代表它已成功完成
      if (!carriedIds.includes(plan.manifest.runId)) {
        await tx.maintenanceRun.updateMany({
          where: { id: plan.manifest.runId, status: 'RUNNING' },
          data: {
            status: 'SUCCEEDED',
            finishedAt: new Date(plan.manifest.createdAt),
            manifestPath: manifestPathFor(plan.dir.name),
          },
        })
      }
      await tx.maintenanceRun.updateMany({
        where: { status: 'RUNNING', id: { notIn: carriedIds } },
        data: {
          status: 'FAILED',
          finishedAt: new Date(),
          result: { error: '備份快照建立時此作業仍在進行，結果未知；還原後標記為中斷' },
        },
      })
    })
  }

  // 每筆媒體資料都要有對應檔案且列在備份 manifest 中；內容引用不可指向不存在的媒體
  private async verifyRelations(manifest: BackupManifest): Promise<{ originals: number; variants: number }> {
    const [assets, variants, dangling] = await Promise.all([
      this.prisma.mediaAsset.findMany({ select: { storageKey: true } }),
      this.prisma.mediaVariant.findMany({ select: { storageKey: true } }),
      this.prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT count(*) AS "count" FROM "content_media_refs" r
        LEFT JOIN "media_assets" m ON m."id" = r."media_id" WHERE m."id" IS NULL`,
    ])
    const listed = new Set(manifest.files.map((file) => file.path))
    // 備份當下就缺少的檔案（只會出現在還原前自動備份）照原狀還原，不視為錯誤
    const knownMissing = new Set(manifest.media.missing)
    const problems: string[] = []
    const check = async (relativePath: string) => {
      if (knownMissing.has(relativePath)) return
      if (!listed.has(`${MEDIA_DIR}/${relativePath}`)) problems.push(`${relativePath}（不在備份 manifest 中）`)
      else if (!(await pathExists(fromPosixRelative(this.config.storage.mediaRoot, relativePath)))) {
        problems.push(`${relativePath}（檔案不存在）`)
      }
    }
    for (const asset of assets) await check(mediaRelativePath('original', asset.storageKey))
    for (const variant of variants) await check(mediaRelativePath('variant', variant.storageKey))
    if ((dangling[0]?.count ?? 0n) > 0n) problems.push(`有 ${dangling[0]?.count} 筆內容引用指向不存在的媒體`)
    if (problems.length > 0) {
      throw new RestoreError(`還原後資料與媒體關聯檢查失敗：${problems.slice(0, 10).join('、')}`)
    }
    return { originals: assets.length, variants: variants.length }
  }

  // 失敗紀錄：資料庫已被覆寫時，先把還原前的維護紀錄寫回，本次紀錄才不會消失
  private async recordFailure(
    runId: string,
    error: unknown,
    plan: RestorePlan,
    state: { carried: CarriedRun[] | null; databaseRestored: boolean; carriedOver: boolean; safety: BackupResult | null },
  ): Promise<void> {
    try {
      if (state.databaseRestored && !state.carriedOver && state.carried !== null) {
        await this.carryOverRuns(state.carried, plan)
      }
      const extra = {
        backupName: plan.dir.name,
        safetyBackupName: state.safety?.name ?? null,
        databaseRestored: state.databaseRestored,
      }
      await this.runs.fail(runId, error, extra)
      await this.audit.record({
        actorId: null,
        resourceType: 'maintenance_run',
        resourceId: runId,
        action: 'maintenance.restore_failed',
        changes: { ...extra, error: errorMessageOf(error) },
      })
    } catch (recordError) {
      this.logger.error(`還原失敗，且無法寫入維護紀錄：${errorMessageOf(recordError)}`)
    }
  }
}

function parseStats(lines: readonly string[]): { users: number; links: number } {
  const read = (key: string) => {
    const line = lines.find((item) => item.startsWith(`NTG_${key}=`))
    const value = line === undefined ? Number.NaN : Number(line.slice(`NTG_${key}=`.length))
    return Number.isSafeInteger(value) ? value : 0
  }
  return { users: read('USERS'), links: read('LINKS') }
}

// 以改名切換 originals／variants（同一磁碟、近乎瞬間）；失敗時把已移動的目錄移回
async function swapMediaDirectories(mediaRoot: string, stagingDir: string, runId: string, safetyPath: string): Promise<void> {
  const previousDir = join(mediaRoot, `.pre-restore-${runId}`)
  await mkdir(previousDir, { recursive: true })
  const moved: Array<{ from: string; to: string }> = []
  try {
    for (const sub of MEDIA_SUBDIRS) {
      const live = join(mediaRoot, sub)
      if (await pathExists(live)) {
        await renameWithRetry(live, join(previousDir, sub))
        moved.push({ from: live, to: join(previousDir, sub) })
      }
      await renameWithRetry(join(stagingDir, sub), live)
      moved.push({ from: join(stagingDir, sub), to: live })
    }
  } catch (error) {
    const rollbackProblems: string[] = []
    for (const step of moved.reverse()) {
      try {
        await renameWithRetry(step.to, step.from)
      } catch (rollbackError) {
        rollbackProblems.push(`${step.to} → ${step.from}：${errorMessageOf(rollbackError)}`)
      }
    }
    throw new RestoreError(
      `資料庫已還原，但切換媒體目錄失敗（可能有程式正在使用媒體檔，請停止 API 後重試）：${errorMessageOf(error)}` +
        (rollbackProblems.length > 0 ? `；且無法移回原目錄：${rollbackProblems.join('；')}` : '') +
        `。還原前的備份在 ${safetyPath}`,
      { cause: error },
    )
  }
  // 舊媒體已包含在還原前備份內
  await rm(previousDir, { recursive: true, force: true, maxRetries: 3 })
  await rm(stagingDir, { recursive: true, force: true, maxRetries: 3 })
}

// Windows 上目錄被其他程序短暫開啟時改名會失敗（EPERM／EBUSY），稍後重試
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      const code = error instanceof Error ? Reflect.get(error, 'code') : undefined
      if (attempt >= 5 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error
      await delay(200 * attempt)
    }
  }
}

// 以 prisma migrate deploy 補套用較新的 migrations（參數陣列呼叫，不經 shell）
async function runMigrateDeploy(repoRoot: string, databaseUrl: string): Promise<void> {
  const apiDir = join(repoRoot, 'apps', 'api')
  const prismaCli = createRequire(join(apiDir, 'package.json')).resolve('prisma/build/index.js')
  const child = spawn(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const output: Buffer[] = []
  child.stdout.on('data', (chunk: Buffer) => output.push(chunk))
  child.stderr.on('data', (chunk: Buffer) => output.push(chunk))
  const [code] = await once(child, 'close')
  if (code !== 0) {
    throw new RestoreError(`補套用 migrations 失敗：${errorMessageOf(Buffer.concat(output).toString('utf8').trim())}`)
  }
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch (error) {
    if (isNotFound(error)) return false
    throw error
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch (error) {
    if (isNotFound(error)) return false
    throw error
  }
}
