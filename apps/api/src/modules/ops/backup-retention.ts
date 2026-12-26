import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { isNotFound, MANIFEST_FILE } from './backup-manifest'

// 備份含預約個資，最多保留 90 天（官網隱私權告知第四項）
export const BACKUP_RETENTION_DAYS = 90
const DAY_MS = 24 * 60 * 60 * 1000
// 系統自動命名的備份（backup-paths.ts 的 defaultBackupName，台北時間）
const AUTO_NAME = /^(?:backup|pre-restore)-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/

export interface PruneResult {
  removed: string[]
  // 自行命名且已過期的備份：可能是刻意留存，只提醒，由管理者確認後刪除
  needsReview: string[]
}

export async function pruneExpiredBackups(backupRoot: string, now: Date = new Date()): Promise<PruneResult> {
  const result: PruneResult = { removed: [], needsReview: [] }
  const cutoff = now.getTime() - BACKUP_RETENTION_DAYS * DAY_MS
  let entries
  try {
    entries = await readdir(backupRoot, { withFileTypes: true })
  } catch (error) {
    if (isNotFound(error)) return result
    throw error
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const path = join(backupRoot, entry.name)
    const auto = AUTO_NAME.exec(entry.name)
    if (auto !== null) {
      const [, year, month, day, hour, minute, second] = auto
      const createdAt = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`)
      if (createdAt < cutoff) {
        await rm(path, { recursive: true, force: true, maxRetries: 3 })
        result.removed.push(entry.name)
      }
    } else if ((await createdTime(path)) < cutoff) {
      result.needsReview.push(entry.name)
    }
  }
  return result
}

// manifest 的建立時間；沒有或無法讀取時以資料夾修改時間代替
async function createdTime(path: string): Promise<number> {
  try {
    const manifest: unknown = JSON.parse(await readFile(join(path, MANIFEST_FILE), 'utf8'))
    if (typeof manifest === 'object' && manifest !== null && 'createdAt' in manifest && typeof manifest.createdAt === 'string') {
      const time = Date.parse(manifest.createdAt)
      if (!Number.isNaN(time)) return time
    }
  } catch (error) {
    if (!isNotFound(error) && !(error instanceof SyntaxError)) throw error
  }
  return (await stat(path)).mtimeMs
}
