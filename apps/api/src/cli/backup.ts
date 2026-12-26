import { BackupService } from '../modules/ops/backup.service'
import { cliInitiator, formatBytes, parseCliOptions } from '../modules/ops/cli-args'
import { AppConfig } from '../config/app-config'
import { BACKUP_RETENTION_DAYS, pruneExpiredBackups } from '../modules/ops/backup-retention'
import { runCli } from './cli-runner'

// npm run backup -- --output storage/backups/NAME
// 匯出一致的資料庫快照、媒體原檔與衍生圖、manifest（相對路徑、SHA-256、大小、schema／app 版本）。
// 資料夾必須位於 BACKUP_ROOT 底下一層且尚不存在；省略 --output 時以 backup-YYYYMMDD-HHmmss 命名。
runCli('backup', async ({ app, args, invocationCwd }) => {
  const options = parseCliOptions(args, ['output'])
  const backups = app.get(BackupService)
  const result = await backups.run({
    output: options.output,
    invocationCwd,
    initiatedBy: cliInitiator(),
    onProgress: (event) => console.log(`[backup] ${event.message}`),
  })
  const { manifest } = result
  const totalBytes = manifest.files.reduce((sum, file) => sum + file.bytes, 0)
  console.log('')
  console.log(`備份位置：${result.displayPath}`)
  console.log(`建立時間：${manifest.createdAt}`)
  console.log(`schema：${manifest.schema.latestMigration ?? '（無）'}；app ${manifest.app.name}@${manifest.app.version}`)
  console.log(`檔案：${manifest.files.length} 個，共 ${formatBytes(totalBytes)}（媒體原檔 ${manifest.media.originals}、衍生圖 ${manifest.media.variants}）`)
  console.log(
    `資料筆數：${Object.entries(manifest.database.counts)
      .map(([table, count]) => `${table} ${count}`)
      .join('、')}`,
  )
  console.log(`耗時：${(result.durationMs / 1000).toFixed(1)} 秒`)
  console.log(`還原指令：npm run restore -- --input ${result.displayPath}`)
  const { removed, needsReview } = await pruneExpiredBackups(app.get(AppConfig).storage.backupRoot)
  if (removed.length > 0) console.log(`已刪除超過 ${BACKUP_RETENTION_DAYS} 天的備份：${removed.join('、')}`)
  if (needsReview.length > 0) {
    console.warn(`注意：自行命名的備份已超過 ${BACKUP_RETENTION_DAYS} 天，內含預約個資，請確認後手動刪除：${needsReview.join('、')}`)
  }
})
