import { isAbsolute, join, relative, resolve, sep } from 'node:path'

// 備份路徑與媒體檔案位置的規則（純函式，方便單元測試）

// 備份資料夾名稱：英數開頭，只含英數、點、底線、連字號
const BACKUP_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

export class BackupPathError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupPathError'
  }
}

export interface ResolvedBackupDir {
  name: string
  absolute: string
}

// 使用者給的 --output／--input 必須是 BACKUP_ROOT 底下的一層資料夾（相對路徑以呼叫時的工作目錄解析）
export function resolveBackupDir(backupRoot: string, input: string, invocationCwd: string): ResolvedBackupDir {
  const trimmed = input.trim()
  if (trimmed === '') throw new BackupPathError('請指定備份資料夾，例如 storage/backups/2026-12-09')
  const absolute = resolve(invocationCwd, trimmed)
  const root = resolve(backupRoot)
  const rel = relative(root, absolute)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.includes(sep) || rel.includes('/')) {
    throw new BackupPathError(`備份資料夾必須直接位於 BACKUP_ROOT（${root}）底下，例如 ${join(root, 'backup-name')}`)
  }
  if (!BACKUP_NAME_PATTERN.test(rel)) {
    throw new BackupPathError(`備份資料夾名稱只能使用英數、點、底線與連字號，且以英數開頭：${rel}`)
  }
  return { name: rel, absolute: join(root, rel) }
}

// 預設名稱：prefix-YYYYMMDD-HHmmss（台北時間）
export function defaultBackupName(prefix: string, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  const date = `${shifted.getUTCFullYear()}${pad(shifted.getUTCMonth() + 1)}${pad(shifted.getUTCDate())}`
  const time = `${pad(shifted.getUTCHours())}${pad(shifted.getUTCMinutes())}${pad(shifted.getUTCSeconds())}`
  return `${prefix}-${date}-${time}`
}

export type MediaFileKind = 'original' | 'variant'

const MEDIA_SUBDIR: Record<MediaFileKind, string> = { original: 'originals', variant: 'variants' }
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/

// storage_key → 相對 MEDIA_ROOT 的路徑（以 / 分隔）。
// storage_key 可能已含 originals/、variants/ 前綴，或只是檔名；兩種都支援。拒絕路徑跳脫與特殊字元
export function mediaRelativePath(kind: MediaFileKind, storageKey: string): string {
  const normalized = storageKey.replaceAll('\\', '/')
  const segments = normalized.split('/')
  if (
    normalized === '' ||
    normalized.startsWith('/') ||
    segments.some((segment) => segment === '' || segment === '.' || segment === '..' || !SAFE_SEGMENT.test(segment))
  ) {
    throw new BackupPathError(`媒體 storage_key 格式不安全：${storageKey}`)
  }
  const subdir = MEDIA_SUBDIR[kind]
  return segments[0] === subdir ? normalized : `${subdir}/${normalized}`
}

// 顯示用：BACKUP_ROOT 在專案內時顯示相對專案根目錄的路徑（以 / 分隔）
export function displayBackupPath(repoRoot: string, backupRoot: string, name: string): string {
  const absolute = join(resolve(backupRoot), name)
  const rel = relative(resolve(repoRoot), absolute)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return absolute
  return rel.split(sep).join('/')
}

// 把以 / 分隔的相對路徑轉成某目錄下的絕對路徑
export function fromPosixRelative(base: string, relativePath: string): string {
  return join(base, ...relativePath.split('/'))
}
