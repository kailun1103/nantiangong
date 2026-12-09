import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { config as loadDotenv } from 'dotenv'
import { findRepoRoot } from './repo-root'

export interface LoadEnvFileOptions {
  // 找不到 .env 時改讀 .env.example；只給不連線的工具（例如 OpenAPI 匯出）使用
  fallbackToExample?: boolean
}

// 載入專案根目錄的 .env；已存在的環境變數優先，不會被檔案覆寫
export function loadRootEnvFile(options: LoadEnvFileOptions = {}): string | undefined {
  const root = findRepoRoot()
  const envPath = join(root, '.env')
  if (existsSync(envPath)) {
    loadDotenv({ path: envPath, quiet: true })
    return envPath
  }
  if (options.fallbackToExample) {
    const examplePath = join(root, '.env.example')
    if (existsSync(examplePath)) {
      loadDotenv({ path: examplePath, quiet: true })
      return examplePath
    }
  }
  return undefined
}
