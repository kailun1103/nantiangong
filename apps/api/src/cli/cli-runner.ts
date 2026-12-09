import 'reflect-metadata'
import type { INestApplicationContext } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { AppModule } from '../app.module'
import { ConfigValidationError, loadAppConfig } from '../config/app-config'

export interface CliContext {
  app: INestApplicationContext
  // 指令列參數（不含 node 與腳本路徑）
  args: readonly string[]
  // 呼叫 npm 指令時的工作目錄（npm 的 INIT_CWD），解析使用者給的相對路徑用
  invocationCwd: string
}

// 本機指令的共用入口：驗證設定、建立 Nest application context（不啟動 HTTP），結束時關閉連線。
// 用法：runCli('admin:bootstrap', async ({ app }) => { const users = app.get(SomeService); ... })
// 失敗時印出訊息並以非 0 結束；不顯示為成功
export function runCli(name: string, task: (context: CliContext) => Promise<void>): void {
  void execute(name, task).then(
    () => {
      process.exitCode = 0
    },
    (error: unknown) => {
      if (error instanceof ConfigValidationError) console.error(error.message)
      // 預設只印訊息，避免使用者看到一長串 stack trace；排查問題時設 CLI_DEBUG=1 顯示完整錯誤
      else if (error instanceof Error && process.env.CLI_DEBUG !== '1') {
        console.error(`[${name}] 失敗：${error.message}`)
        console.error('（需要完整錯誤細節時，請設定環境變數 CLI_DEBUG=1 後重新執行）')
      } else console.error(`[${name}] 失敗：`, error)
      process.exitCode = 1
    },
  )
}

async function execute(name: string, task: (context: CliContext) => Promise<void>): Promise<void> {
  loadAppConfig()
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'], abortOnError: false })
  try {
    await task({ app, args: process.argv.slice(2), invocationCwd: process.env.INIT_CWD ?? process.cwd() })
  } finally {
    await app.close()
  }
  console.log(`[${name}] 完成`)
}

// 尚未實作的指令：明確失敗，不假裝成功
export function notImplementedCli(name: string, owner: string): void {
  console.error(`[${name}] 尚未實作（由 ${owner} 階段完成）。此指令目前不會執行任何動作。`)
  process.exitCode = 1
}
