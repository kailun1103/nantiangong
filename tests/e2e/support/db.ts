import { Pool, type QueryResultRow } from 'pg'
import { getE2EEnvironment } from './env.ts'

/*
 * E2E 斷言與測試資料準備用的資料庫連線，只連到 E2E 資料庫（env.ts 決定）。
 * fixtures.ts 為每個 worker 建立一個實例並在結束時關閉；一律用參數化查詢（$1、$2…）。
 */
export class E2EDatabase {
  private readonly pool: Pool

  constructor(connectionString: string = getE2EEnvironment().databaseUrl) {
    this.pool = new Pool({ connectionString, max: 4 })
  }

  /** 回傳所有資料列 */
  async query<T extends QueryResultRow>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    const result = await this.pool.query<T>(sql, [...params])
    return result.rows
  }

  /** 必須恰好一列，否則拋錯 */
  async one<T extends QueryResultRow>(sql: string, params: readonly unknown[] = []): Promise<T> {
    const rows = await this.query<T>(sql, params)
    const [row] = rows
    if (rows.length !== 1 || row === undefined) {
      throw new Error(`預期查詢回傳 1 列，實際 ${rows.length} 列：${sql}`)
    }
    return row
  }

  /** 0 或 1 列；超過一列拋錯 */
  async maybeOne<T extends QueryResultRow>(sql: string, params: readonly unknown[] = []): Promise<T | undefined> {
    const rows = await this.query<T>(sql, params)
    if (rows.length > 1) throw new Error(`預期查詢最多回傳 1 列，實際 ${rows.length} 列：${sql}`)
    return rows[0]
  }

  /** 單一數值，例如 select count(*)::int as count … */
  async count(sql: string, params: readonly unknown[] = []): Promise<number> {
    const row = await this.one<{ count: number | string }>(sql, params)
    const value = Number(row.count)
    if (!Number.isFinite(value)) throw new Error(`count 欄位不是數字：${String(row.count)}`)
    return value
  }

  async close(): Promise<void> {
    await this.pool.end()
  }
}
