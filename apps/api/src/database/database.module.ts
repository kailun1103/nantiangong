import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common'
import { Pool } from 'pg'
import { AppConfig } from '../config/app-config'
import { createPgPool, PG_POOL } from './pg-pool'
import { PrismaService } from './prisma.service'

// 全域資料庫模組：提供 PrismaService 與共用的 pg Pool
@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      inject: [AppConfig],
      useFactory: (config: AppConfig): Pool => createPgPool({ connectionString: config.database.url }),
    },
    PrismaService,
  ],
  exports: [PG_POOL, PrismaService],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // onApplicationShutdown 在所有 onModuleDestroy（Prisma 斷線、Session store 關閉）之後執行
  async onApplicationShutdown(): Promise<void> {
    if (!this.pool.ended) await this.pool.end()
  }
}
