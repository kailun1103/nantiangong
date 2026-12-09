import { Prisma } from '../../generated/prisma/client'
import type { AdminRole, AdminStatus } from '../../generated/prisma/enums'
import type { TransactionClient } from '../../database/transactions'

export interface LockedAdminRow {
  id: string
  role: AdminRole
  status: AdminStatus
}

// 在交易內一次鎖定「所有 ACTIVE SUPERVISOR」與指定帳號（依 id 排序取得鎖，避免死鎖）。
// READ COMMITTED 下，等待中的交易在取得鎖後會重新檢查條件：已被別人降級／停用的主管不會再出現在結果中，
// 之後再用新的 snapshot 計算剩餘主管，兩位主管同時互相降級或停用時至少保留一位
export async function lockSupervisorsAnd(tx: TransactionClient, ids: readonly string[]): Promise<Map<string, LockedAdminRow>> {
  const uniqueIds = [...new Set(ids)]
  const rows = await tx.$queryRaw<LockedAdminRow[]>(
    Prisma.sql`
      SELECT "id"::text AS "id", "role"::text AS "role", "status"::text AS "status"
      FROM "admin_users"
      WHERE ("role" = 'SUPERVISOR' AND "status" = 'ACTIVE')
        ${uniqueIds.length > 0 ? Prisma.sql`OR "id" = ANY(${uniqueIds}::uuid[])` : Prisma.empty}
      ORDER BY "id"
      FOR UPDATE
    `,
  )
  return new Map(rows.map((row) => [row.id, row]))
}

// 鎖定後計算其他（不含 excludeId）仍為 ACTIVE SUPERVISOR 的帳號數；INVITED 不計入
export async function countOtherActiveSupervisors(tx: TransactionClient, excludeId: string): Promise<number> {
  return tx.adminUser.count({ where: { role: 'SUPERVISOR', status: 'ACTIVE', id: { not: excludeId } } })
}
