import { runCli } from '../src/cli/cli-runner'
import { AppConfig } from '../src/config/app-config'
import { PrismaService } from '../src/database/prisma.service'
import { AuditService } from '../src/modules/audit/audit.service'
import { formatContentSeedReport } from './seed-data/content-seed'
import { formatDemoSeedReport, runDemoSeed } from './seed-data/demo-seed'
import { assertMigrationsApplied } from './seed-data/migrations-check'

// npm run db:seed:demo：只供本機展示的示範資料（標示「示範」的活動、未來示範時段，並為初始服務開啟預約）。
// 會先執行正式 seed 補齊內容；可重入。production 環境拒絕執行，避免示範內容被當成正式公告或可預約時間
runCli('db:seed:demo', async ({ app }) => {
  if (app.get(AppConfig).isProduction) {
    throw new Error('NODE_ENV=production 時不可建立示範資料；示範活動與時段只供本機展示')
  }
  const prisma = app.get(PrismaService)
  await assertMigrationsApplied(prisma)
  const report = await runDemoSeed({ prisma, audit: app.get(AuditService) })
  for (const line of formatContentSeedReport(report.content)) console.log(`[db:seed:demo] ${line}`)
  for (const line of formatDemoSeedReport(report)) console.log(`[db:seed:demo] ${line}`)
})
