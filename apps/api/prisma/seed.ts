import { runCli } from '../src/cli/cli-runner'
import { PrismaService } from '../src/database/prisma.service'
import { AuditService } from '../src/modules/audit/audit.service'
import { assertMigrationsApplied } from './seed-data/migrations-check'
import { formatContentSeedReport, runContentSeed } from './seed-data/content-seed'

// npm run db:seed：可重入的正式初始資料（宮廟、網站資訊、首頁、六項服務、神明、道長）。
// 依穩定 key 建立或補缺，已存在的內容一律不修改；不建立管理員帳號，也不匯入示範活動。
runCli('db:seed', async ({ app }) => {
  const prisma = app.get(PrismaService)
  await assertMigrationsApplied(prisma)
  const report = await runContentSeed({ prisma, audit: app.get(AuditService) })
  for (const line of formatContentSeedReport(report)) console.log(`[db:seed] ${line}`)
})
