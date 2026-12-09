import { Module } from '@nestjs/common'
import { LocalMediaStorage } from './local-media-storage.service'
import { MediaStorage } from './media-storage'

// 媒體檔案儲存；目前使用本機 adapter，將來換雲端只需改這裡的 useClass
@Module({
  providers: [{ provide: MediaStorage, useClass: LocalMediaStorage }],
  exports: [MediaStorage],
})
export class MediaStorageModule {}
