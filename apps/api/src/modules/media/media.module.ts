import { Module } from '@nestjs/common'
import { MulterModule } from '@nestjs/platform-express'
import { AppConfig } from '../../config/app-config'
import { AdminMediaController } from './admin-media.controller'
import { MediaHeroService } from './hero/media-hero.service'
import { MediaAccessService } from './media-access.service'
import { MediaFilesController } from './media-files.controller'
import { MediaImportService } from './media-import.service'
import { MediaIngestService } from './media-ingest.service'
import { MediaService } from './media.service'
import { MediaProcessorService } from './processing/media-processor.service'
import { MediaStorage } from './storage/media-storage'
import { MediaStorageModule } from './storage/media-storage.module'
import { createStagingUploadStorage } from './upload/staging-upload.storage'

// 媒體庫：上傳（multipart 直接寫入 staging）、Sharp 處理、/api/v1/admin/media 管理端點，
// 以及 /media/:id/:variant 圖片端點（不加 /api/v1 前綴）；首頁主視覺高解析版由 MediaHeroService 在背景產生
@Module({
  imports: [
    MediaStorageModule,
    MulterModule.registerAsync({
      imports: [MediaStorageModule],
      inject: [AppConfig, MediaStorage],
      useFactory: (config: AppConfig, storage: MediaStorage) => ({
        storage: createStagingUploadStorage(storage),
        // 檔名使用 UTF-8（中文檔名）；只收一個檔案與少量文字欄位
        defParamCharset: 'utf8',
        limits: { fileSize: config.media.maxUploadBytes, files: 1, fields: 5, parts: 6 },
      }),
    }),
  ],
  controllers: [AdminMediaController, MediaFilesController],
  providers: [MediaService, MediaIngestService, MediaProcessorService, MediaAccessService, MediaImportService, MediaHeroService],
  exports: [MediaService, MediaIngestService, MediaImportService, MediaHeroService, MediaStorageModule],
})
export class MediaModule {}
