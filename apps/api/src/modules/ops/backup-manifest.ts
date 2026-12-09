import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

// 備份資料夾的 manifest（manifest.json）格式與檢查工具。
// 資料夾結構：manifest.json、database.dump、media/originals/…、media/variants/…
// manifest 最後才寫入；資料夾內有 INCOMPLETE 標記或缺 manifest 都不是可用備份。

export const MANIFEST_FILE = 'manifest.json'
export const INCOMPLETE_MARKER = 'INCOMPLETE'
export const DATABASE_DUMP_FILE = 'database.dump'
export const MEDIA_DIR = 'media'
export const MANIFEST_FORMAT = 'nantiangong-backup'
export const MANIFEST_FORMAT_VERSION = 1

export interface ManifestFile {
  // 相對備份資料夾、以 / 分隔
  path: string
  sha256: string
  bytes: number
}

export interface BackupManifest {
  format: typeof MANIFEST_FORMAT
  formatVersion: typeof MANIFEST_FORMAT_VERSION
  // 建立此備份的 maintenance run
  runId: string
  createdAt: string
  app: { name: string; version: string }
  schema: {
    // 備份當下已套用的 migrations（依名稱排序），最後一筆即 schema 版本
    migrations: string[]
    latestMigration: string | null
  }
  database: {
    file: string
    format: 'pg_dump-custom'
    serverVersion: string
    sourceDatabase: string
    // 只保留結構、不匯出資料的資料表
    excludedTableData: string[]
    // 主要資料表筆數（還原後核對用）
    counts: Record<string, number>
  }
  media: {
    originals: number
    variants: number
    bytes: number
    // 還原前自動備份會盡量保存現況：資料庫有記錄但檔案不存在、或原檔與 SHA-256 不符的媒體（相對 MEDIA_ROOT）
    missing: string[]
    mismatched: string[]
  }
  files: ManifestFile[]
}

export class ManifestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ManifestError'
  }
}

const SHA256_PATTERN = /^[0-9a-f]{64}$/
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/

// 備份內的相對路徑：只能是 database.dump 或 media/ 下的檔案；拒絕絕對路徑、..、反斜線與特殊字元
export function isSafeBackupRelativePath(path: string): boolean {
  if (path === '' || path.length > 512 || path.includes('\\') || path.startsWith('/')) return false
  const segments = path.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..' || !SAFE_SEGMENT.test(segment))) {
    return false
  }
  return path === DATABASE_DUMP_FILE || (segments[0] === MEDIA_DIR && segments.length >= 3)
}

// 解析並驗證 manifest；任何格式問題都丟出 ManifestError（還原時在覆寫前拒絕）
export function parseManifest(text: string): BackupManifest {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new ManifestError('manifest.json 不是有效的 JSON')
  }
  const root = asRecord(raw, 'manifest')
  if (root.format !== MANIFEST_FORMAT) throw new ManifestError('manifest 格式不是南天宮網站備份')
  if (root.formatVersion !== MANIFEST_FORMAT_VERSION) {
    throw new ManifestError(`不支援的 manifest 版本：${String(root.formatVersion)}（支援 ${MANIFEST_FORMAT_VERSION}）`)
  }
  const app = asRecord(root.app, 'app')
  const schema = asRecord(root.schema, 'schema')
  const database = asRecord(root.database, 'database')
  const media = asRecord(root.media, 'media')
  const migrations = asStringArray(schema.migrations, 'schema.migrations')
  const latestMigration = schema.latestMigration === null ? null : asString(schema.latestMigration, 'schema.latestMigration')
  if (latestMigration !== (migrations.at(-1) ?? null)) {
    throw new ManifestError('manifest 的 schema.latestMigration 與 migrations 不一致')
  }
  if (database.format !== 'pg_dump-custom') throw new ManifestError('不支援的資料庫備份格式')
  const databaseFile = asString(database.file, 'database.file')
  if (databaseFile !== DATABASE_DUMP_FILE) throw new ManifestError('database.file 必須是 database.dump')

  const filesRaw = root.files
  if (!Array.isArray(filesRaw)) throw new ManifestError('manifest 缺少 files 清單')
  const seen = new Set<string>()
  const files: ManifestFile[] = filesRaw.map((item, index) => {
    const entry = asRecord(item, `files[${index}]`)
    const path = asString(entry.path, `files[${index}].path`)
    if (!isSafeBackupRelativePath(path)) throw new ManifestError(`manifest 含不安全或不允許的路徑：${path}`)
    const key = path.toLowerCase()
    if (seen.has(key)) throw new ManifestError(`manifest 路徑重複：${path}`)
    seen.add(key)
    const sha256 = asString(entry.sha256, `files[${index}].sha256`)
    if (!SHA256_PATTERN.test(sha256)) throw new ManifestError(`manifest 的 SHA-256 格式錯誤：${path}`)
    const bytes = asNonNegativeInt(entry.bytes, `files[${index}].bytes`)
    return { path, sha256, bytes }
  })
  if (!files.some((file) => file.path === DATABASE_DUMP_FILE)) throw new ManifestError('manifest 未列出 database.dump')

  const countsRaw = asRecord(database.counts, 'database.counts')
  const counts: Record<string, number> = {}
  for (const [table, value] of Object.entries(countsRaw)) counts[table] = asNonNegativeInt(value, `database.counts.${table}`)

  return {
    format: MANIFEST_FORMAT,
    formatVersion: MANIFEST_FORMAT_VERSION,
    runId: asString(root.runId, 'runId'),
    createdAt: asIsoDate(root.createdAt, 'createdAt'),
    app: { name: asString(app.name, 'app.name'), version: asString(app.version, 'app.version') },
    schema: { migrations, latestMigration },
    database: {
      file: databaseFile,
      format: 'pg_dump-custom',
      serverVersion: asString(database.serverVersion, 'database.serverVersion'),
      sourceDatabase: asString(database.sourceDatabase, 'database.sourceDatabase'),
      excludedTableData: asStringArray(database.excludedTableData, 'database.excludedTableData'),
      counts,
    },
    media: {
      originals: asNonNegativeInt(media.originals, 'media.originals'),
      variants: asNonNegativeInt(media.variants, 'media.variants'),
      bytes: asNonNegativeInt(media.bytes, 'media.bytes'),
      missing: media.missing === undefined ? [] : asStringArray(media.missing, 'media.missing'),
      mismatched: media.mismatched === undefined ? [] : asStringArray(media.mismatched, 'media.mismatched'),
    },
    files,
  }
}

function asRecord(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ManifestError(`manifest 欄位 ${field} 格式錯誤`)
  }
  return Object.fromEntries(Object.entries(value))
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') throw new ManifestError(`manifest 欄位 ${field} 必須是非空字串`)
  return value
}

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) throw new ManifestError(`manifest 欄位 ${field} 必須是字串陣列`)
  return value.map((item, index) => asString(item, `${field}[${index}]`))
}

function asNonNegativeInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ManifestError(`manifest 欄位 ${field} 必須是非負整數`)
  }
  return value
}

function asIsoDate(value: unknown, field: string): string {
  const text = asString(value, field)
  if (Number.isNaN(new Date(text).getTime())) throw new ManifestError(`manifest 欄位 ${field} 不是有效時間`)
  return text
}

export interface FileDigest {
  sha256: string
  bytes: number
}

// 串流計算檔案 SHA-256 與大小
export async function hashFile(path: string): Promise<FileDigest> {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(path)) {
    if (!(chunk instanceof Buffer)) throw new Error('讀取檔案時得到非二進位資料')
    hash.update(chunk)
    bytes += chunk.length
  }
  return { sha256: hash.digest('hex'), bytes }
}

// 複製檔案（目的地不可已存在）並同時計算 SHA-256；回傳的是寫入內容的雜湊
export async function copyFileWithHash(source: string, destination: string): Promise<FileDigest> {
  const hash = createHash('sha256')
  let bytes = 0
  const tap = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk)
      bytes += chunk.length
      callback(null, chunk)
    },
  })
  await pipeline(createReadStream(source), tap, createWriteStream(destination, { flags: 'wx' }))
  return { sha256: hash.digest('hex'), bytes }
}

export interface VerifyIssue {
  path: string
  problem: 'missing' | 'size' | 'sha256'
}

// 逐檔核對 manifest 列出的大小與 SHA-256
export async function verifyManifestFiles(
  resolvePath: (relativePath: string) => string,
  files: readonly ManifestFile[],
): Promise<VerifyIssue[]> {
  const issues: VerifyIssue[] = []
  for (const file of files) {
    const absolute = resolvePath(file.path)
    let size: number
    try {
      size = (await stat(absolute)).size
    } catch (error) {
      if (isNotFound(error)) {
        issues.push({ path: file.path, problem: 'missing' })
        continue
      }
      throw error
    }
    if (size !== file.bytes) {
      issues.push({ path: file.path, problem: 'size' })
      continue
    }
    const digest = await hashFile(absolute)
    if (digest.sha256 !== file.sha256) issues.push({ path: file.path, problem: 'sha256' })
  }
  return issues
}

export function describeIssues(issues: readonly VerifyIssue[], limit = 10): string {
  const labels: Record<VerifyIssue['problem'], string> = { missing: '檔案不存在', size: '大小不符', sha256: 'SHA-256 不符' }
  const lines = issues.slice(0, limit).map((issue) => `${issue.path}（${labels[issue.problem]}）`)
  if (issues.length > limit) lines.push(`…另有 ${issues.length - limit} 個問題`)
  return lines.join('；')
}

export function isNotFound(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, 'code') === 'ENOENT'
}
