import 'reflect-metadata'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from '../app.module'
import { applyRoutingConfig } from '../app.setup'
import { loadRootEnvFile } from '../config/env-file'
import { findRepoRoot } from '../config/repo-root'
import { buildOpenApiDocument } from './openapi-document'

// 匯出 OpenAPI 規格：只建立 Nest 模組圖（不 init、不 listen），因此不連資料庫、不寄信。
// 用法：npm run openapi:export -- [--output <path>]，預設寫到 packages/contracts/openapi.json
async function exportOpenApi(): Promise<void> {
  // 沒有 .env 時（例如全新 clone）以 .env.example 的非敏感範例值建立設定；匯出不會使用連線
  loadRootEnvFile({ fallbackToExample: true })
  const output = resolveOutputPath(process.argv.slice(2))

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn'],
    abortOnError: false,
  })
  try {
    applyRoutingConfig(app)
    const document = buildOpenApiDocument(app)
    mkdirSync(dirname(output), { recursive: true })
    writeFileSync(output, `${JSON.stringify(document, null, 2)}\n`, 'utf8')
    console.log(`OpenAPI 規格已輸出：${output}`)
  } finally {
    await app.close()
  }
}

function resolveOutputPath(args: readonly string[]): string {
  const index = args.indexOf('--output')
  if (index === -1) return resolve(findRepoRoot(), 'packages', 'contracts', 'openapi.json')
  const value = args[index + 1]
  if (value === undefined || value.startsWith('--')) throw new Error('--output 需要指定檔案路徑')
  // 相對路徑以呼叫者的工作目錄（npm 的 INIT_CWD）為準
  return resolve(process.env.INIT_CWD ?? process.cwd(), value)
}

exportOpenApi().catch((error: unknown) => {
  console.error('OpenAPI 匯出失敗：', error)
  process.exit(1)
})
