import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common'
import connectPgSimple from 'connect-pg-simple'
import session from 'express-session'
import { Pool } from 'pg'
import { PG_POOL } from '../../../database/pg-pool'
import { SESSION_TABLE_NAME } from '../auth.constants'

const PgStore = connectPgSimple(session)

// PostgreSQL Session store（connect-pg-simple），與 Prisma 共用 pg Pool。
// 延遲到第一次取用才建立，OpenAPI 匯出等不啟動 HTTP 的情境不會連線或排程清理。
@Injectable()
export class SessionStoreService implements OnModuleDestroy {
  private readonly logger = new Logger('SessionStore')
  private store: InstanceType<typeof PgStore> | undefined

  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  getStore(): session.Store {
    this.store ??= new PgStore({
      pool: this.pool,
      tableName: SESSION_TABLE_NAME,
      createTableIfMissing: false,
      // 每 15 分鐘清除過期 session
      pruneSessionInterval: 15 * 60,
      errorLog: (...args: unknown[]) => {
        this.logger.error(args.map((arg) => (arg instanceof Error ? (arg.stack ?? arg.message) : String(arg))).join(' '))
      },
    })
    return this.store
  }

  onModuleDestroy(): void {
    // 只停止清理排程；共用的 Pool 由 DatabaseModule 關閉
    this.store?.close()
  }
}
