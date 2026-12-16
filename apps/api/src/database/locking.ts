import { Prisma } from '../generated/prisma/client'
import type { TransactionClient } from './transactions'

// 允許以 SELECT … FOR UPDATE 鎖定的資料表；表名不能參數化，因此只接受白名單
export const LOCKABLE_TABLES = [
  'admin_users',
  'booking_services',
  'appointment_slots',
  'appointments',
  'content_entries',
  'media_assets',
  'internal_schedules',
] as const

export type LockableTable = (typeof LOCKABLE_TABLES)[number]

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// 在交易內以參數化 SQL 鎖定多筆資料列，依 id 排序取得鎖，避免不同操作以相反順序造成死鎖。
// 回傳實際鎖到（存在）的 id，已排序；不存在的 id 不會出現在結果中。
// 用法：const locked = await lockRowsForUpdate(tx, 'appointment_slots', [oldSlotId, newSlotId])
export async function lockRowsForUpdate(
  tx: TransactionClient,
  table: LockableTable,
  ids: readonly string[],
): Promise<string[]> {
  if (!LOCKABLE_TABLES.includes(table)) throw new Error(`不允許鎖定的資料表：${table}`)
  const sortedIds = [...new Set(ids.map((id) => id.toLowerCase()))].sort()
  if (sortedIds.length === 0) return []
  const invalid = sortedIds.find((id) => !UUID_PATTERN.test(id))
  if (invalid !== undefined) throw new Error(`鎖定的 id 不是 UUID：${invalid}`)

  const rows = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT "id"::text AS "id" FROM ${Prisma.raw(`"${table}"`)} WHERE "id" = ANY(${sortedIds}::uuid[]) ORDER BY "id" FOR UPDATE`,
  )
  return rows.map((row) => row.id)
}

// 鎖定單筆；回傳該筆是否存在
// 用法：if (!(await lockRowForUpdate(tx, 'appointments', id))) throw new AppError('NOT_FOUND')
export async function lockRowForUpdate(tx: TransactionClient, table: LockableTable, id: string): Promise<boolean> {
  const locked = await lockRowsForUpdate(tx, table, [id])
  return locked.length === 1
}
