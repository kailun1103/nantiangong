import { Global, Module } from '@nestjs/common'
import { AuditQueryController } from './audit-query.controller'
import { AuditQueryService } from './audit-query.service'
import { AuditService } from './audit.service'

// 全域提供 AuditService（寫入）；GET /admin/audit-logs 查詢（ops 實作）
@Global()
@Module({
  controllers: [AuditQueryController],
  providers: [AuditService, AuditQueryService],
  exports: [AuditService],
})
export class AuditModule {}
