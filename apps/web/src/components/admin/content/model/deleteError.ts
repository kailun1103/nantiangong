import { getErrorMessage, isForbidden, isNotFound } from '../../../../lib/api/errors'
import { ContentApiError, isEditConflict } from '../../../../hooks/admin/content/errors'
import { editPath, kindFromApi } from '../../../../pages/admin/content/kinds'
import { isContentInUse } from './issues'

/** 永久刪除失敗時對話框顯示的內容 */
export interface DeleteFailure {
  message: string
  /** CONTENT_IN_USE：仍引用這筆內容、需要先改選的來源（label 由後端提供，可直接顯示） */
  references: Array<{ label: string; href: string }>
  /** 列表上的資料已過時（其他人修改或已刪除）：呼叫端要重新取得列表 */
  refreshList: boolean
}

/**
 * 刪除失敗的訊息：
 * - EDIT_CONFLICT：其他人剛改過，列表重新整理後請使用者再確認；
 * - FORBIDDEN：沒有權限；
 * - CONTENT_IN_USE：後端訊息＋引用來源清單（連到來源的編輯頁）；
 * - 其他（發布過、服務已有預約紀錄等 INVALID_TRANSITION、找不到、網路）：後端或共用的錯誤訊息。
 */
export function describeDeleteError(error: unknown, itemLabel: string): DeleteFailure {
  if (isEditConflict(error)) {
    return { message: `這筆${itemLabel}剛被其他人修改，列表已重新整理，請確認後再刪除。`, references: [], refreshList: true }
  }
  if (isForbidden(error)) return { message: '沒有權限執行這個操作。', references: [], refreshList: false }
  if (isContentInUse(error)) {
    const references = error instanceof ContentApiError ? error.references : []
    return {
      message: getErrorMessage(error),
      references: references.map((reference) => ({ label: reference.label, href: editPath(kindFromApi(reference.kind), reference.entryId) })),
      refreshList: false,
    }
  }
  // 找不到：可能已被其他人刪除，列表也要更新
  return { message: getErrorMessage(error), references: [], refreshList: isNotFound(error) }
}
