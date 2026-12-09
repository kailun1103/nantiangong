import { createInterface } from 'node:readline/promises'
import { cliInitiator, CliArgsError, formatBytes, parseCliOptions } from '../modules/ops/cli-args'
import { type RestorePlan, RestoreService } from '../modules/ops/restore.service'
import { runCli } from './cli-runner'

// npm run restore -- --input storage/backups/NAME [--confirm-target 資料庫名稱]
// 先驗證 manifest 與每個檔案、版本相容與目標環境，顯示目標資料庫與媒體目錄並要求輸入資料庫名稱確認；
// 自動化可用 --confirm-target 明確指定（必須與目標資料庫名稱相同）。覆寫前會自動備份目標現況。
runCli('restore', async ({ app, args, invocationCwd }) => {
  const options = parseCliOptions(args, ['input', 'confirm-target'])
  if (options.input === undefined) throw new CliArgsError('請以 --input 指定備份資料夾，例如 --input storage/backups/NAME')
  const input = options.input
  const restore = app.get(RestoreService)
  const result = await restore.run({
    input,
    invocationCwd,
    initiatedBy: cliInitiator(),
    confirmTarget: async (plan) => {
      printPlan(plan)
      const flag = options['confirm-target']
      if (flag !== undefined) {
        console.log(`已以 --confirm-target 指定目標資料庫：${flag}`)
        return flag
      }
      if (!process.stdin.isTTY) {
        throw new CliArgsError('目前不是互動式終端機；自動化請加上 --confirm-target <目標資料庫名稱>')
      }
      const prompt = createInterface({ input: process.stdin, output: process.stdout })
      try {
        return await prompt.question(`請輸入目標資料庫名稱「${plan.target.database}」以確認覆寫：`)
      } finally {
        prompt.close()
      }
    },
    onProgress: (event) => console.log(`[restore] ${event.message}`),
  })
  console.log('')
  console.log(`已從 ${result.backupName} 還原。還原前的備份：${result.safetyBackup.displayPath}`)
  console.log(`媒體：原檔 ${result.media.originals}、衍生圖 ${result.media.variants}`)
  console.log(
    `已登出 ${result.invalidatedLogins} 個登入、撤銷 ${result.revokedLinks} 個未使用的邀請／重設連結，${result.usersInvalidated} 個帳號需重新登入`,
  )
  if (result.appliedMigrations.length > 0) console.log(`已補套用 migrations：${result.appliedMigrations.join('、')}`)
  console.log(`耗時：${(result.durationMs / 1000).toFixed(1)} 秒`)
})

function printPlan(plan: RestorePlan): void {
  const { manifest } = plan
  const totalBytes = manifest.files.reduce((sum, file) => sum + file.bytes, 0)
  console.log('')
  console.log('=== 還原確認 ===')
  console.log(`備份：${plan.displayPath}（建立於 ${manifest.createdAt}，來源資料庫 ${manifest.database.sourceDatabase}）`)
  console.log(`版本：schema ${manifest.schema.latestMigration ?? '（無）'}；app ${manifest.app.name}@${manifest.app.version}`)
  console.log(`內容：檔案 ${manifest.files.length} 個（${formatBytes(totalBytes)}），已逐檔校驗 SHA-256`)
  console.log(`目標資料庫：${plan.targetLabel}`)
  console.log(`目標媒體目錄：${plan.mediaRoot}`)
  if (plan.pendingMigrations.length > 0) console.log(`還原後將補套用 migrations：${plan.pendingMigrations.join('、')}`)
  if (plan.otherConnections > 0) {
    console.log(`注意：目前有 ${plan.otherConnections} 個其他連線使用目標資料庫，建議先停止 API 再還原`)
  }
  console.log('目標資料庫與媒體會被覆寫；覆寫前會先自動備份目標現況。所有登入會被登出、未使用的連結會失效。')
}
