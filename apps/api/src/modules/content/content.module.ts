import { Module } from '@nestjs/common'
import { ContentAdminController } from './content-admin.controller'
import { ContentAdminService } from './content-admin.service'
import { ContentPreviewService } from './content-preview.service'
import { ContentPublicController } from './content-public.controller'
import { ContentPublicService } from './content-public.service'
import { ContentWorkflowService } from './content-workflow.service'

// 內容草稿、版本、發布與公開內容 API。AuditModule 為全域模組，直接注入 AuditService
@Module({
  controllers: [ContentAdminController, ContentPublicController],
  providers: [ContentAdminService, ContentWorkflowService, ContentPublicService, ContentPreviewService],
  exports: [ContentAdminService, ContentWorkflowService, ContentPublicService],
})
export class ContentModule {}
