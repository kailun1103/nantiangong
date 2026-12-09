import { getE2EEnvironment } from './env.ts'
import { E2ESetupError, prepareE2EEnvironment, spawnNpm } from './prepare-environment.ts'

/*
 * Playwright webServer（API）的啟動指令：node tests/e2e/support/start-api.ts
 *
 * 為什麼不用 Playwright 的 globalSetup 重建資料庫：Playwright 1.65 會先啟動 webServer、
 * 之後才執行 globalSetup（runner 的 createGlobalSetupTasks：plugin setup → globalSetup），
 * API 會在資料庫還沒建好時啟動，重建時也會被強制斷線。因此改在 API 啟動前由這支程式完成
 * 安全檢查、重建 DB、migrate 與 seed，成功後才交給 npm run start -w @nantiangong/api。
 */

const e2e = getE2EEnvironment()

try {
  await prepareE2EEnvironment(e2e)
} catch (error) {
  if (error instanceof E2ESetupError) console.error(`\n[e2e] ${error.message}\n`)
  else console.error(error)
  process.exit(1)
}

console.log(`[e2e] 啟動 API（${e2e.apiOrigin}）`)
const child = spawnNpm(['run', 'start', '-w', '@nantiangong/api'], e2e)

// Windows 上 Playwright 以 taskkill /T 結束整個程序樹；其他平台轉送訊號給子程序
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => child.kill(signal))
}
child.once('error', (error) => {
  console.error(`[e2e] 無法啟動 API：${error.message}`)
  process.exit(1)
})
child.once('exit', (code, signal) => {
  if (code !== 0) console.error(`[e2e] API 已結束（${signal ?? `exit code ${code}`}）`)
  process.exit(code ?? 1)
})
