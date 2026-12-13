import type { StatusTone } from '../ui/StatusBadge'
import type { MaintenanceKind, MaintenanceRun } from '../../../hooks/admin/ops/api'

/* 維護紀錄的中文標籤與摘要格式化 */

export const MAINTENANCE_KIND_LABELS: Record<MaintenanceKind, string> = {
  BACKUP: '備份',
  RESTORE: '還原',
  MEDIA_IMPORT: '素材匯入',
}

export const MAINTENANCE_KINDS: MaintenanceKind[] = ['BACKUP', 'RESTORE', 'MEDIA_IMPORT']

export function isMaintenanceKind(value: string): value is MaintenanceKind {
  return MAINTENANCE_KINDS.some((kind) => kind === value)
}

/** 狀態顯示：執行中但已沒有程序持有維護鎖時顯示「已中斷」 */
export function runStatus(run: Pick<MaintenanceRun, 'status' | 'interrupted'>): { label: string; tone: StatusTone } {
  if (run.status === 'RUNNING') return run.interrupted ? { label: '已中斷', tone: 'danger' } : { label: '執行中', tone: 'info' }
  if (run.status === 'SUCCEEDED') return { label: '成功', tone: 'success' }
  return { label: '失敗', tone: 'danger' }
}

export function formatDuration(ms: number | null): string {
  if (ms === null) return '—'
  if (ms < 1000) return `${ms} 毫秒`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds.toFixed(1)} 秒`
  const minutes = Math.floor(seconds / 60)
  return `${minutes} 分 ${Math.round(seconds % 60)} 秒`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(1)} ${units[unit]}`
}

interface SummaryField {
  label: string
  format?: (value: unknown) => string | null
}

const asCount = (value: unknown) => (typeof value === 'number' ? `${value}` : null)
const asText = (value: unknown) => (typeof value === 'string' && value ? value : null)
const asBytes = (value: unknown) => (typeof value === 'number' ? formatBytes(value) : null)
const asList = (value: unknown) =>
  Array.isArray(value) && value.length > 0 ? value.filter((item) => typeof item === 'string').join('、') : null
/** 還原失敗或中斷時，資料庫是否已被備份內容覆寫 */
const asDatabaseRestored = (value: unknown) =>
  value === true ? '是（已換成備份的內容）' : value === false ? '否（維持還原前的資料）' : null

/** 摘要中顯示的欄位與順序；其他欄位（例如逐表筆數）不顯示，避免畫面過長 */
const SUMMARY_FIELDS: Record<string, SummaryField> = {
  fileCount: { label: '檔案數', format: asCount },
  totalBytes: { label: '大小', format: asBytes },
  mediaOriginals: { label: '媒體原檔', format: asCount },
  mediaVariants: { label: '衍生圖', format: asCount },
  mediaMissing: { label: '缺少的媒體檔', format: asCount },
  mediaMismatched: { label: '內容不符的媒體檔', format: asCount },
  latestMigration: { label: '資料庫版本', format: asText },
  appVersion: { label: '程式版本', format: asText },
  databaseRestored: { label: '資料庫已還原', format: asDatabaseRestored },
  safetyBackupName: { label: '還原前備份', format: asText },
  sourceDatabase: { label: '來源資料庫', format: asText },
  appliedMigrations: { label: '補套用版本', format: asList },
  invalidatedLogins: { label: '已登出的登入', format: asCount },
  revokedLinks: { label: '撤銷的未用連結', format: asCount },
  total: { label: '總筆數', format: asCount },
  imported: { label: '已匯入', format: asCount },
  duplicates: { label: '重複略過', format: asCount },
  failed: { label: '失敗', format: asCount },
  processingFailed: { label: '處理失敗', format: asCount },
}

export function describeSummary(summary: MaintenanceRun['summary']): Array<{ key: string; label: string; value: string }> {
  if (!summary) return []
  const lines: Array<{ key: string; label: string; value: string }> = []
  for (const [key, field] of Object.entries(SUMMARY_FIELDS)) {
    if (!(key in summary)) continue
    const value = (field.format ?? asText)(summary[key])
    if (value !== null) lines.push({ key, label: field.label, value })
  }
  return lines
}

/** 可用備份的還原指令（顯示給維護者複製，網頁本身不執行） */
export function restoreCommand(run: Pick<MaintenanceRun, 'backupPath'>): string | null {
  if (!run.backupPath) return null
  const path = /\s/.test(run.backupPath) ? `"${run.backupPath}"` : run.backupPath
  return `npm run restore -- --input ${path}`
}
