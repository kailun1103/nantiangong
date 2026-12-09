import { runCli } from './cli-runner'
import { MediaImportService, type ImportItemResult } from '../modules/media/media-import.service'

// npm run media:import -- --manifest assets/photo-index.csv
// 相對路徑以專案根目錄解析；逐列驗證後匯入，列出成功／重複／失敗，不修改來源檔
runCli('media:import', async ({ app, args }) => {
  const manifest = parseArgs(args)
  const importer = app.get(MediaImportService)
  console.log(`[media:import] manifest：${manifest}`)

  const summary = await importer.run({
    manifest,
    onItem: (item, index, total) => console.log(`  [${index + 1}/${total}] ${formatItem(item)}`),
  })

  const mib = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(0)} MiB`
  console.log('')
  console.log(`[media:import] 共 ${summary.total} 筆：新匯入 ${summary.imported}、重複 ${summary.duplicates}、失敗 ${summary.failed}`)
  if (summary.processingFailed > 0) {
    console.log(`[media:import] 其中 ${summary.processingFailed} 筆衍生圖處理失敗，可在後台媒體庫重試`)
  }
  console.log(`[media:import] 耗時 ${(summary.durationMs / 1000).toFixed(1)} 秒；程序記憶體高峰（RSS）${mib(summary.peakRssBytes)}`)
  console.log(`[media:import] 維護紀錄 id：${summary.runId}`)

  const problems = summary.items.filter((item) => item.outcome === 'failed' || item.reason !== undefined)
  if (problems.length > 0) {
    console.log('[media:import] 需要處理的項目：')
    for (const item of problems) console.log(`  第 ${item.line} 行 ${item.filename}：${item.reason ?? ''}`)
    throw new Error(`有 ${problems.length} 筆未完成，請依上方清單處理後重新執行（已匯入的會判為重複）`)
  }
})

function parseArgs(args: readonly string[]): string {
  let manifest: string | undefined
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--manifest') {
      manifest = args[index + 1]
      index += 1
    } else if (arg !== undefined && arg.startsWith('--manifest=')) {
      manifest = arg.slice('--manifest='.length)
    } else {
      throw new Error(`不認得的參數：${arg ?? ''}。用法：npm run media:import -- --manifest assets/photo-index.csv`)
    }
  }
  if (manifest === undefined || manifest.trim() === '') {
    throw new Error('請指定 manifest。用法：npm run media:import -- --manifest assets/photo-index.csv')
  }
  return manifest.trim()
}

function formatItem(item: ImportItemResult): string {
  switch (item.outcome) {
    case 'imported':
      return item.reason === undefined ? `匯入 ${item.filename}` : `匯入 ${item.filename}（${item.reason}）`
    case 'duplicate':
      return `重複 ${item.filename}（已存在，略過）`
    case 'failed':
      return `失敗 第 ${item.line} 行 ${item.filename}：${item.reason ?? ''}`
  }
}
