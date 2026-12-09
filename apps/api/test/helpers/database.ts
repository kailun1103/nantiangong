import type { PrismaService } from '../../src/database/prisma.service'

// 清空測試資料庫的所有資料表（保留 migrations 紀錄）。只允許名稱含 test 的資料庫
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  const [current] = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`
  if (current === undefined || !current.name.includes('test')) {
    throw new Error(`拒絕清空非測試資料庫：${current?.name ?? '未知'}`)
  }
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `
  if (tables.length === 0) return
  const list = tables.map(({ tablename }) => `"public"."${tablename.replaceAll('"', '""')}"`).join(', ')
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`)
}
