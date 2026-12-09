import { Logger } from '@nestjs/common'
import { Pool } from 'pg'

// Prisma（adapter-pg）與 Session store 共用同一個 pg Pool
export const PG_POOL = Symbol('PG_POOL')

export interface CreatePgPoolOptions {
  connectionString: string
  applicationName?: string
  max?: number
}

export function createPgPool(options: CreatePgPoolOptions): Pool {
  const pool = new Pool({
    connectionString: options.connectionString,
    application_name: options.applicationName ?? 'nantiangong-api',
    max: options.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  })
  // 閒置連線斷線時 pg 會發出 error 事件；不處理會讓程序崩潰。只記錄，下次查詢會重新連線
  const logger = new Logger('PgPool')
  pool.on('error', (error) => {
    logger.error(`閒置的資料庫連線發生錯誤：${error.message}`, error.stack)
  })
  return pool
}
