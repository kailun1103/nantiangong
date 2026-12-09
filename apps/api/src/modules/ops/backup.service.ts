import { mkdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Injectable, Logger } from '@nestjs/common'
import { AppConfig } from '../../config/app-config'
import { AuditService } from '../audit/audit.service'
import {
  type BackupManifest,
  copyFileWithHash,
  DATABASE_DUMP_FILE,
  describeIssues,
  hashFile,
  INCOMPLETE_MARKER,
  isNotFound,
  MANIFEST_FILE,
  MANIFEST_FORMAT,
  MANIFEST_FORMAT_VERSION,
  type ManifestFile,
  MEDIA_DIR,
  verifyManifestFiles,
} from './backup-manifest'
import {
  defaultBackupName,
  displayBackupPath,
  fromPosixRelative,
  mediaRelativePath,
  resolveBackupDir,
  type ResolvedBackupDir,
} from './backup-paths'
import { acquireMaintenanceSessionLock, releaseMaintenanceSessionLock } from './maintenance-lock'
import { errorMessageOf, MaintenanceRunsService, manifestPathFor } from './maintenance-runs.service'
import {
  EXCLUDED_TABLE_DATA,
  type MediaInventory,
  openMaintenanceClient,
  readAppInfo,
  readAppliedMigrations,
  readMediaInventory,
  readServerVersion,
  readTableCounts,
} from './ops-database'
import {
  type DatabaseTarget,
  dumpDatabase,
  listDumpEntries,
  parseDatabaseTarget,
  type PostgresContainer,
  resolvePostgresContainer,
} from './postgres-tools'

export type BackupStage = 'lock' | 'snapshot' | 'media' | 'verify' | 'done'

export interface BackupProgress {
  stage: BackupStage
  message: string
}

export type ProgressHandler = (event: BackupProgress) => void | Promise<void>

export interface BackupOptions {
  // 使用者指定的資料夾（BACKUP_ROOT 底下一層）；省略時以 backup-YYYYMMDD-HHmmss 命名
  output?: string
  invocationCwd: string
  initiatedBy: string
  onProgress?: ProgressHandler
}

export interface LockedBackupOptions {
  dir: ResolvedBackupDir
  initiatedBy: string
  onProgress?: ProgressHandler
  // 還原前的自動備份：盡量保存現況，媒體檔案缺漏或不符時記錄在 manifest 而不中止（一般備份一律中止）
  tolerateMediaProblems?: boolean
}

export interface BackupResult {
  runId: string
  name: string
  absolutePath: string
  // 相對專案根目錄的位置（還原指令用）
  displayPath: string
  manifest: BackupManifest
  durationMs: number
}

export class BackupError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'BackupError'
  }
}

const SHA256_HEX = /^[0-9a-f]{64}$/

// 備份：一致的資料庫快照（pg_dump，排除 Session 資料）＋該快照引用的媒體原檔與衍生圖＋manifest。
// 整段持有維護鎖（禁止永久刪除媒體）；失敗時刪除未完成的資料夾並記錄 FAILED，不會留下看似可用的備份。
@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name)

  constructor(
    private readonly config: AppConfig,
    private readonly runs: MaintenanceRunsService,
    private readonly audit: AuditService,
  ) {}

  resolveOutput(output: string | undefined, invocationCwd: string): ResolvedBackupDir {
    return resolveBackupDir(this.config.storage.backupRoot, output ?? defaultBackupName('backup'), invocationCwd)
  }

  async run(options: BackupOptions): Promise<BackupResult> {
    const dir = this.resolveOutput(options.output, options.invocationCwd)
    const lockClient = await openMaintenanceClient(this.config.database.url, 'nantiangong-backup-lock')
    try {
      await options.onProgress?.({ stage: 'lock', message: '取得維護鎖（備份期間禁止永久刪除媒體）' })
      await acquireMaintenanceSessionLock(lockClient)
      try {
        return await this.createLocked({ dir, initiatedBy: options.initiatedBy, onProgress: options.onProgress })
      } finally {
        await releaseMaintenanceSessionLock(lockClient)
      }
    } finally {
      await lockClient.end()
    }
  }

  // 呼叫端必須已持有維護鎖（還原前的安全備份也走這裡）
  async createLocked(options: LockedBackupOptions): Promise<BackupResult> {
    const startedAt = Date.now()
    const { dir } = options
    const runId = await this.runs.start('BACKUP', options.initiatedBy)
    let created = false
    try {
      await mkdir(this.config.storage.backupRoot, { recursive: true })
      try {
        await mkdir(dir.absolute)
      } catch (error) {
        if (error instanceof Error && Reflect.get(error, 'code') === 'EEXIST') {
          // 訊息會寫進維護紀錄並顯示在後台，只放相對路徑，不暴露主機上的絕對路徑
          const shown = displayBackupPath(this.config.storage.repoRoot, this.config.storage.backupRoot, dir.name)
          throw new BackupError(`備份資料夾已存在，不會覆寫：${shown}`)
        }
        throw error
      }
      created = true
      await writeFile(join(dir.absolute, INCOMPLETE_MARKER), '備份尚未完成或已失敗，不可用於還原。\n', { flag: 'wx' })

      const target = parseDatabaseTarget(this.config.database.url)
      const container = await resolvePostgresContainer(target, this.config.storage.repoRoot)

      await options.onProgress?.({ stage: 'snapshot', message: `匯出資料庫快照（${target.database}）` })
      const snapshot = await this.dumpSnapshot(container, target, join(dir.absolute, DATABASE_DUMP_FILE))

      await options.onProgress?.({
        stage: 'media',
        message: `複製媒體：原檔 ${snapshot.media.originals.length} 個、衍生圖 ${snapshot.media.variants.length} 個`,
      })
      const copied = await this.copyMedia(snapshot.media, dir.absolute, options.tolerateMediaProblems ?? false)
      const mediaFiles = copied.files

      await options.onProgress?.({ stage: 'verify', message: '校驗備份檔案' })
      const dumpDigest = await hashFile(join(dir.absolute, DATABASE_DUMP_FILE))
      const files: ManifestFile[] = [{ path: DATABASE_DUMP_FILE, ...dumpDigest }, ...mediaFiles]
      const app = await readAppInfo(this.config.storage.repoRoot)
      const manifest: BackupManifest = {
        format: MANIFEST_FORMAT,
        formatVersion: MANIFEST_FORMAT_VERSION,
        runId,
        createdAt: new Date().toISOString(),
        app,
        schema: { migrations: snapshot.migrations, latestMigration: snapshot.migrations.at(-1) ?? null },
        database: {
          file: DATABASE_DUMP_FILE,
          format: 'pg_dump-custom',
          serverVersion: snapshot.serverVersion,
          sourceDatabase: target.database,
          excludedTableData: [...EXCLUDED_TABLE_DATA],
          counts: snapshot.counts,
        },
        media: {
          originals: snapshot.media.originals.length,
          variants: snapshot.media.variants.length,
          bytes: mediaFiles.reduce((sum, file) => sum + file.bytes, 0),
          missing: copied.missing,
          mismatched: copied.mismatched,
        },
        files,
      }
      await this.verify(container, dir.absolute, manifest)

      // manifest 最後寫入（先寫暫存檔再改名），接著移除未完成標記
      const tempManifest = join(dir.absolute, `${MANIFEST_FILE}.tmp`)
      await writeFile(tempManifest, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' })
      await rename(tempManifest, join(dir.absolute, MANIFEST_FILE))
      await unlink(join(dir.absolute, INCOMPLETE_MARKER))

      const durationMs = Date.now() - startedAt
      const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0)
      const summary = {
        backupName: dir.name,
        fileCount: files.length,
        totalBytes,
        mediaOriginals: manifest.media.originals,
        mediaVariants: manifest.media.variants,
        latestMigration: manifest.schema.latestMigration,
        ...(copied.missing.length + copied.mismatched.length > 0
          ? { mediaMissing: copied.missing.length, mediaMismatched: copied.mismatched.length }
          : {}),
        appVersion: app.version,
        counts: snapshot.counts,
        durationMs,
      }
      await this.runs.succeed(runId, summary, manifestPathFor(dir.name))
      await this.audit.record({
        actorId: null,
        resourceType: 'maintenance_run',
        resourceId: runId,
        action: 'maintenance.backup_succeeded',
        changes: { backupName: dir.name, fileCount: files.length, totalBytes, latestMigration: manifest.schema.latestMigration },
      })
      await options.onProgress?.({ stage: 'done', message: `備份完成：${dir.name}` })
      return {
        runId,
        name: dir.name,
        absolutePath: dir.absolute,
        displayPath: displayBackupPath(this.config.storage.repoRoot, this.config.storage.backupRoot, dir.name),
        manifest,
        durationMs,
      }
    } catch (error) {
      const cleanup = created ? await removePartialBackup(dir.absolute) : null
      await this.recordFailure(runId, error, {
        backupName: dir.name,
        durationMs: Date.now() - startedAt,
        ...(cleanup === null ? {} : { cleanupProblem: cleanup }),
      })
      throw error
    }
  }

  // 失敗紀錄寫不進去（例如資料庫中斷）時只記錄伺服器日誌，仍以原始錯誤回報給呼叫端
  private async recordFailure(runId: string, error: unknown, extra: Record<string, unknown>): Promise<void> {
    try {
      await this.runs.fail(runId, error, extra)
      await this.audit.record({
        actorId: null,
        resourceType: 'maintenance_run',
        resourceId: runId,
        action: 'maintenance.backup_failed',
        changes: { ...extra, error: errorMessageOf(error) },
      })
    } catch (recordError) {
      this.logger.error(`備份失敗，且無法寫入維護紀錄：${errorMessageOf(recordError)}`)
    }
  }

  // 在 REPEATABLE READ 交易內匯出快照：媒體清單、筆數、migrations 與 pg_dump 看到的是同一個時間點
  private async dumpSnapshot(
    container: PostgresContainer,
    target: DatabaseTarget,
    dumpFile: string,
  ): Promise<{ media: MediaInventory; migrations: string[]; counts: Record<string, number>; serverVersion: string }> {
    const client = await openMaintenanceClient(this.config.database.url, 'nantiangong-backup-snapshot')
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      const exported = await client.query<{ snapshot: string }>('SELECT pg_export_snapshot() AS snapshot')
      const snapshotId = exported.rows[0]?.snapshot
      if (snapshotId === undefined) throw new BackupError('無法取得資料庫快照')
      const media = await readMediaInventory(client)
      const migrations = await readAppliedMigrations(client)
      const counts = await readTableCounts(client)
      const serverVersion = await readServerVersion(client)
      await dumpDatabase(container, target, dumpFile, { snapshot: snapshotId, excludeTableData: EXCLUDED_TABLE_DATA })
      await client.query('COMMIT')
      return { media, migrations, counts, serverVersion }
    } catch (error) {
      // 唯讀交易，回復失敗不影響資料；以原始錯誤回報
      await client.query('ROLLBACK').catch(() => undefined)
      throw error
    } finally {
      await client.end()
    }
  }

  // 複製快照引用的原檔與衍生圖；原檔內容需與資料庫記錄的 SHA-256 相符
  private async copyMedia(
    media: MediaInventory,
    backupDir: string,
    tolerateProblems: boolean,
  ): Promise<{ files: ManifestFile[]; missing: string[]; mismatched: string[] }> {
    const mediaRoot = this.config.storage.mediaRoot
    const entries = [
      ...media.originals.map((item) => ({
        relativePath: mediaRelativePath('original', item.storageKey),
        expectedSha256: SHA256_HEX.test(item.sha256.toLowerCase()) ? item.sha256.toLowerCase() : null,
      })),
      ...media.variants.map((item) => ({ relativePath: mediaRelativePath('variant', item.storageKey), expectedSha256: null })),
    ]
    const files: ManifestFile[] = []
    const missing: string[] = []
    const mismatched: string[] = []
    const seen = new Set<string>()
    for (const entry of entries) {
      if (seen.has(entry.relativePath)) continue
      seen.add(entry.relativePath)
      const backupPath = `${MEDIA_DIR}/${entry.relativePath}`
      const destination = fromPosixRelative(backupDir, backupPath)
      await mkdir(dirname(destination), { recursive: true })
      try {
        const digest = await copyFileWithHash(fromPosixRelative(mediaRoot, entry.relativePath), destination)
        if (entry.expectedSha256 !== null && digest.sha256 !== entry.expectedSha256) {
          mismatched.push(entry.relativePath)
          // 寬鬆模式仍保存目前的檔案內容（以實際雜湊列入 manifest）
          if (!tolerateProblems) continue
        }
        files.push({ path: backupPath, ...digest })
      } catch (error) {
        if (!isNotFound(error)) throw error
        missing.push(entry.relativePath)
      }
    }
    if (!tolerateProblems && (missing.length > 0 || mismatched.length > 0)) {
      const parts: string[] = []
      if (missing.length > 0) parts.push(`媒體檔案不存在 ${missing.length} 個：${missing.slice(0, 5).join('、')}`)
      if (mismatched.length > 0) {
        parts.push(`原檔內容與資料庫 SHA-256 不符 ${mismatched.length} 個：${mismatched.slice(0, 5).join('、')}`)
      }
      throw new BackupError(`${parts.join('；')}。請先修復媒體目錄（${mediaRoot}）再備份`)
    }
    return { files, missing, mismatched }
  }

  // 完成後校驗：每個檔案的大小與 SHA-256、dump 可被 pg_restore 讀取
  private async verify(container: PostgresContainer, backupDir: string, manifest: BackupManifest): Promise<void> {
    const issues = await verifyManifestFiles((path) => fromPosixRelative(backupDir, path), manifest.files)
    if (issues.length > 0) throw new BackupError(`備份校驗失敗：${describeIssues(issues)}`)
    const entries = await listDumpEntries(container, join(backupDir, DATABASE_DUMP_FILE))
    if (entries === 0) throw new BackupError('備份校驗失敗：資料庫 dump 沒有任何內容')
  }
}

// 刪除失敗備份的資料夾；刪不掉時回傳原因（資料夾內仍有 INCOMPLETE 標記，還原會拒絕）
async function removePartialBackup(path: string): Promise<string | null> {
  try {
    await rm(path, { recursive: true, force: true, maxRetries: 3 })
    return null
  } catch (error) {
    return `無法刪除未完成的備份資料夾（內含 INCOMPLETE 標記，不會被當成可用備份）：${errorMessageOf(error)}`
  }
}
