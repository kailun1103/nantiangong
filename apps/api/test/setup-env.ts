import { loadRootEnvFile } from '../src/config/env-file'
import { resolveTestEnvironment } from './support/test-environment'

// 每個測試檔載入前：讀根目錄 .env，再把資料庫與儲存位置換成測試專用值
loadRootEnvFile()
const originalDatabaseUrl = process.env.NTG_DEV_DATABASE_URL ?? process.env.DATABASE_URL
const testEnv = resolveTestEnvironment()

if (originalDatabaseUrl !== undefined) process.env.NTG_DEV_DATABASE_URL = originalDatabaseUrl
process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = testEnv.databaseUrl
process.env.MEDIA_ROOT = testEnv.mediaRoot
process.env.BACKUP_ROOT = testEnv.backupRoot
// supertest 走 HTTP，secure Cookie 不會被送回
process.env.SESSION_COOKIE_SECURE = 'false'
process.env.SWAGGER_ENABLED = 'false'
// 測試會大量登入；預設放寬限流，測試限流時用 createTestApp({ env: { RATE_LIMIT_LOGIN_LIMIT: '3' } }) 覆寫
process.env.RATE_LIMIT_LOGIN_LIMIT = '10000'
process.env.RATE_LIMIT_PUBLIC_LIMIT = '10000'
