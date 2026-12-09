import type { Readable } from 'node:stream'

// 媒體檔案儲存的小介面。資料庫只存相對 MEDIA_ROOT 的 storage key：
//   原檔 originals/<id 前兩碼>/<id>.<副檔名>，衍生圖 variants/<id 前兩碼>/<id>/<variant>-<隨機碼>.webp
// 處理中的暫存檔放在 staging，成功後才移入正式位置；正式位置的檔案不覆寫（換圖產生新 asset／新 key）。
// 將來換雲端 adapter 時只替換這個 provider，內容 payload 的 media ID 不變。
export abstract class MediaStorage {
  // 建立 originals／variants／staging 目錄
  abstract ensureReady(): Promise<void>

  // staging 內新的暫存檔絕對路徑（檔案尚未建立）
  abstract createStagingPath(label: string, extension?: string): string

  // 確認路徑位於 staging 內；用於處理 multer 等外部提供的路徑
  abstract isStagingPath(path: string): boolean

  // 把 staging 檔移到 key 的正式位置；key 已存在時拒絕，不覆寫既有位元
  abstract commitStagedFile(stagingPath: string, key: string): Promise<void>

  // 處理（Sharp）用的本機絕對路徑；key 會先驗證，拒絕路徑跳脫
  abstract localPath(key: string): string

  // 讀取檔案；不存在回 null
  abstract openRead(key: string): Promise<{ stream: Readable; size: number } | null>

  abstract exists(key: string): Promise<boolean>

  // 刪除單一 key；不存在視為成功。只會刪除該 key 本身，不做萬用字元或目錄刪除
  abstract remove(key: string): Promise<void>

  // 刪除 staging 暫存檔；不存在視為成功
  abstract removeStaging(path: string): Promise<void>

  // 清除超過 maxAgeMs 的 staging 暫存檔，回傳刪除數量
  abstract cleanupStaging(maxAgeMs: number): Promise<number>
}

const KEY_PATTERN = /^(originals|variants)\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/

// storage key 格式檢查：只允許 originals／variants 下的相對路徑，不允許 . 或 .. 片段、反斜線與絕對路徑
export function isValidStorageKey(key: string): boolean {
  if (!KEY_PATTERN.test(key)) return false
  return key.split('/').every((segment) => segment !== '.' && segment !== '..')
}

// 依媒體 id 分散目錄，避免單一資料夾檔案過多
function shard(mediaId: string): string {
  return mediaId.slice(0, 2).toLowerCase()
}

export function originalKey(mediaId: string, extension: string): string {
  return `originals/${shard(mediaId)}/${mediaId}.${extension}`
}

export function variantKey(mediaId: string, variant: string, token: string): string {
  return `variants/${shard(mediaId)}/${mediaId}/${variant}-${token}.webp`
}
