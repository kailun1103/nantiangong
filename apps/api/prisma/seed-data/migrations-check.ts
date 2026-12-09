import type { PrismaService } from '../../src/database/prisma.service'

// seed 前確認資料庫已套用全部 migrations（沒有未完成或已回滾的紀錄）
export async function assertMigrationsApplied(prisma: PrismaService): Promise<void> {
  const [status] = await prisma.$queryRaw<Array<{ pending: number }>>`
    SELECT COUNT(*)::int AS pending FROM "_prisma_migrations" WHERE "finished_at" IS NULL OR "rolled_back_at" IS NOT NULL
  `
  if (status === undefined || status.pending > 0) {
    throw new Error('資料庫有未完成或已回滾的 migration，請先執行 npm run db:migrate')
  }
}
