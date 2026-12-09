import { ApiError, getErrorMessage } from '../../../lib/api/errors'

/*
 * 預約後台常見錯誤的判斷與說明。
 * 版本衝突（EDIT_CONFLICT）或狀態已被他人改變（INVALID_TRANSITION）時，畫面要重新取得資料，
 * 不可用舊畫面覆寫別人的處理。
 */

export function isStaleError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'EDIT_CONFLICT' || error.code === 'INVALID_TRANSITION')
}

export function isCapacityError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === 'SLOT_FULL' || error.code === 'SLOT_CLOSED' || error.code === 'SERVICE_UNAVAILABLE')
}

export const STALE_MESSAGE = '這筆資料剛被其他人更新，畫面已重新整理為最新狀態，請確認後再操作。'

/** 給使用者看的錯誤說明；名額、服務類錯誤用預約情境的文字 */
export function bookingErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'SLOT_FULL':
        return '這個時段已額滿，原本的預約沒有變更，請改選其他時段。'
      case 'SLOT_CLOSED':
        return '這個時段已關閉，原本的預約沒有變更，請改選其他時段。'
      case 'SERVICE_UNAVAILABLE':
        return '這個時段不接受所選的服務，或服務已停止預約；原本的預約沒有變更，請重新選擇。'
      case 'SLOT_OVERLAP':
        return '這個時間與其他時段重疊。所有時段共用同一組接待資源，請調整時間（前後相接可以）。'
      case 'EDIT_CONFLICT':
      case 'INVALID_TRANSITION':
        return STALE_MESSAGE
    }
  }
  return getErrorMessage(error)
}
