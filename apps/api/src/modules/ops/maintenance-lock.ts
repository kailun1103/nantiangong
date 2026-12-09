import type { Client } from 'pg'
import { setTimeout as delay } from 'node:timers/promises'
import { AppError } from '../../common/errors/app-error'
import type { TransactionClient } from '../../database/transactions'

// 維護鎖：PostgreSQL advisory lock（以資料庫為範圍）。
// - backup／restore 以 session 級 pg_advisory_lock 持有整段期間；
// - 媒體永久刪除在交易內以 pg_try_advisory_xact_lock 檢查，取不到代表維護進行中，應拒絕（409 MAINTENANCE_LOCKED）。
export const MAINTENANCE_LOCK_KEY = 72002001

// 在交易內嘗試取得維護鎖（交易結束自動釋放）；回傳 false 表示備份／還原正在進行
export async function tryMaintenanceXactLock(tx: TransactionClient): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(${MAINTENANCE_LOCK_KEY}::bigint) AS "locked"`
  return rows[0]?.locked === true
}

// 永久刪除等破壞性操作前呼叫：維護進行中丟出 MAINTENANCE_LOCKED
// 用法：await runInTransaction(prisma, async (tx) => { await assertNoMaintenanceInProgress(tx); ... })
export async function assertNoMaintenanceInProgress(tx: TransactionClient): Promise<void> {
  if (!(await tryMaintenanceXactLock(tx))) {
    throw new AppError('MAINTENANCE_LOCKED', '備份或還原作業進行中，暫時無法永久刪除，請稍後再試')
  }
}

// 目前資料庫是否有任何連線持有維護鎖（session 或交易級）
export async function isMaintenanceLockHeld(query: Pick<TransactionClient, '$queryRaw'>): Promise<boolean> {
  // bigint 鍵的 advisory lock 在 pg_locks 以 classid（高 32 位元）、objid（低 32 位元）、objsubid = 1 表示
  const rows = await query.$queryRaw<Array<{ held: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM pg_locks
      WHERE locktype = 'advisory'
        AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
        AND classid = 0 AND objid = ${MAINTENANCE_LOCK_KEY}::bigint::oid AND objsubid = 1
        AND granted
    ) AS "held"`
  return rows[0]?.held === true
}

export interface AcquireSessionLockOptions {
  // 取不到鎖時的最長等待（毫秒）；永久刪除交易很短，稍等即可取得
  waitMs?: number
}

// 以專用連線取得 session 級維護鎖；取不到（其他備份／還原進行中）時丟出錯誤
export async function acquireMaintenanceSessionLock(client: Client, options: AcquireSessionLockOptions = {}): Promise<void> {
  const deadline = Date.now() + (options.waitMs ?? 5_000)
  for (;;) {
    const result = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1::bigint) AS locked', [
      MAINTENANCE_LOCK_KEY,
    ])
    if (result.rows[0]?.locked === true) return
    if (Date.now() >= deadline) {
      throw new MaintenanceLockError('另一個備份或還原作業正在進行（維護鎖已被占用），請等它完成後再執行')
    }
    await delay(250)
  }
}

export async function releaseMaintenanceSessionLock(client: Client): Promise<void> {
  await client.query('SELECT pg_advisory_unlock($1::bigint)', [MAINTENANCE_LOCK_KEY])
}

export class MaintenanceLockError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MaintenanceLockError'
  }
}
