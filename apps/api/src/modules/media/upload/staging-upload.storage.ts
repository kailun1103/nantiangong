import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import type { Request } from 'express'
import type { StorageEngine } from 'multer'
import type { MediaStorage } from '../storage/media-storage'

type HandleFileCallback = (error?: unknown, info?: Partial<Express.Multer.File>) => void

// multer 儲存引擎：上傳串流直接寫入 MEDIA_ROOT/staging，不在記憶體保留整個檔案。
// 超過 limits.fileSize 時 multer 會中斷並呼叫 _removeFile 清除暫存檔
export function createStagingUploadStorage(storage: MediaStorage): StorageEngine {
  return {
    _handleFile(_req: Request, file: Express.Multer.File, callback: HandleFileCallback): void {
      const path = storage.createStagingPath('upload', '.upload')
      let size = 0
      file.stream.on('data', (chunk: Buffer) => {
        size += chunk.length
      })
      pipeline(file.stream, createWriteStream(path, { flags: 'wx' })).then(
        () => callback(null, { path, size }),
        (error: unknown) => {
          storage.removeStaging(path).then(
            () => callback(error),
            () => callback(error),
          )
        },
      )
    },
    _removeFile(_req: Request, file: Express.Multer.File, callback: (error: Error | null) => void): void {
      if (typeof file.path !== 'string' || file.path === '') {
        callback(null)
        return
      }
      storage.removeStaging(file.path).then(
        () => callback(null),
        (error: unknown) => callback(error instanceof Error ? error : new Error(String(error))),
      )
    },
  }
}
