import { Module } from '@nestjs/common'
import { BackupService } from './backup.service'
import { MaintenanceRunsController } from './maintenance-runs.controller'
import { MaintenanceRunsService } from './maintenance-runs.service'
import { RestoreService } from './restore.service'

// 本機維護：備份／還原（只由 CLI 呼叫，不提供觸發端點）與維護紀錄查詢；稽核查詢在 AuditModule
// 媒體永久刪除的維護鎖檢查：import { assertNoMaintenanceInProgress } from '../ops/maintenance-lock'
@Module({
  controllers: [MaintenanceRunsController],
  providers: [MaintenanceRunsService, BackupService, RestoreService],
  exports: [MaintenanceRunsService, BackupService, RestoreService],
})
export class OpsModule {}
