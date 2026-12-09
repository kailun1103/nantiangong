/*
 * 上傳佇列（純狀態邏輯，可單獨測試）。每個檔案的狀態：
 *   queued 等待上傳 → uploading 上傳中（有進度）→ processing 處理中（伺服器產生衍生圖）
 *   → ready 可使用／duplicate 已在媒體庫／failed 處理失敗（可重試處理）／rejected 上傳失敗
 * 上傳失敗分兩種：網路中斷、伺服器暫時錯誤可重新上傳；檔案本身不合格（格式、損壞、過大）重送結果相同，只能移除。
 */
import { ApiError } from '../../../lib/api/errors'

export type UploadItemState = 'queued' | 'uploading' | 'processing' | 'ready' | 'duplicate' | 'failed' | 'rejected'

export interface UploadItem {
  key: string
  file: File
  state: UploadItemState
  /** 0–1；只有上傳中有意義 */
  progress: number
  /** 結果或錯誤說明 */
  message: string
  mediaId: string | null
  /** 上傳失敗（rejected）時，重新上傳同一個檔案是否可能成功 */
  retryable: boolean
}

export type UploadAction =
  | { type: 'add'; items: UploadItem[] }
  | { type: 'start'; key: string }
  | { type: 'progress'; key: string; progress: number }
  | { type: 'uploaded'; key: string }
  | { type: 'finish'; key: string; state: 'ready' | 'duplicate' | 'failed'; message: string; mediaId: string | null }
  | { type: 'finish'; key: string; state: 'rejected'; message: string; mediaId: null; retryable: boolean }
  | { type: 'retry'; key: string }
  | { type: 'retryProcessing'; key: string }
  | { type: 'remove'; key: string }
  | { type: 'clearFinished' }

export const ACCEPTED_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const ACCEPT_ATTRIBUTE = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'

/** 瀏覽器端的初步檢查（伺服器仍會以實際解碼驗證） */
export function precheckFile(file: File): string | null {
  const typeOk = ACCEPTED_UPLOAD_TYPES.some((type) => type === file.type)
  const extensionOk = /\.(jpe?g|png|webp)$/i.test(file.name)
  if (!typeOk && !extensionOk) return '只接受 JPEG、PNG、WebP 圖片'
  if (file.size === 0) return '檔案是空的'
  return null
}

// 伺服器判定檔案本身不合格的狀態碼：400 損壞或空檔、413 檔案或像素過大、415 格式不符
const FILE_PROBLEM_STATUSES: readonly number[] = [400, 413, 415]

/** 上傳錯誤是否值得重新上傳同一個檔案（網路中斷、伺服器暫時錯誤、登入過期等） */
export function isRetryableUploadError(error: unknown): boolean {
  return !(error instanceof ApiError && FILE_PROBLEM_STATUSES.includes(error.status))
}

let sequence = 0

export function createUploadItems(files: readonly File[]): UploadItem[] {
  return files.map((file) => {
    sequence += 1
    const problem = precheckFile(file)
    return {
      key: `upload-${Date.now()}-${sequence}`,
      file,
      state: problem === null ? 'queued' : 'rejected',
      progress: 0,
      message: problem ?? '',
      mediaId: null,
      // 瀏覽器端檢查不通過的檔案重送也一樣，不提供重試
      retryable: false,
    }
  })
}

const FINISHED: readonly UploadItemState[] = ['ready', 'duplicate']

export function isActive(item: UploadItem): boolean {
  return item.state === 'uploading' || item.state === 'processing'
}

/** 上傳失敗且重送可能成功，才顯示「重試」 */
export function canRetryUpload(item: UploadItem): boolean {
  return item.state === 'rejected' && item.retryable
}

export function uploadQueueReducer(items: UploadItem[], action: UploadAction): UploadItem[] {
  const update = (key: string, patch: Partial<UploadItem>): UploadItem[] =>
    items.map((item) => (item.key === key ? { ...item, ...patch } : item))

  switch (action.type) {
    case 'add':
      return [...items, ...action.items]
    case 'start':
      return update(action.key, { state: 'uploading', progress: 0, message: '' })
    case 'progress':
      return update(action.key, { progress: Math.min(1, Math.max(0, action.progress)) })
    case 'uploaded':
      return update(action.key, { state: 'processing', progress: 1 })
    case 'finish':
      return update(action.key, {
        state: action.state,
        message: action.message,
        mediaId: action.mediaId,
        retryable: action.state === 'rejected' && action.retryable,
      })
    case 'retry':
      // 上傳失敗：重新排隊上傳同一個檔案（只限可能成功的失敗，例如網路中斷）
      return items.map((item) =>
        item.key === action.key && canRetryUpload(item) ? { ...item, state: 'queued', progress: 0, message: '', retryable: false } : item,
      )
    case 'retryProcessing':
      return update(action.key, { state: 'processing', message: '' })
    case 'remove':
      return items.filter((item) => item.key !== action.key || isActive(item))
    case 'clearFinished':
      return items.filter((item) => !FINISHED.includes(item.state))
  }
}

export const UPLOAD_STATE_LABELS: Record<UploadItemState, string> = {
  queued: '等待上傳',
  uploading: '上傳中',
  processing: '處理中',
  ready: '可使用',
  duplicate: '已在媒體庫',
  failed: '處理失敗',
  rejected: '上傳失敗',
}
