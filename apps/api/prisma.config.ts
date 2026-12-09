import { join } from 'node:path'
import { defineConfig } from 'prisma/config'
import { loadRootEnvFile } from './src/config/env-file'

// Prisma CLI 設定：schema 依領域拆檔放在 prisma/schema/，連線字串來自根目錄 .env。
// generate 不需要連線，因此 DATABASE_URL 缺少時不設定 datasource（migrate 指令會自行報錯）。
loadRootEnvFile()

const databaseUrl = process.env.DATABASE_URL

export default defineConfig({
  schema: join(__dirname, 'prisma', 'schema'),
  migrations: {
    path: join(__dirname, 'prisma', 'migrations'),
    seed: 'node -r @swc-node/register prisma/seed.ts',
  },
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
})
