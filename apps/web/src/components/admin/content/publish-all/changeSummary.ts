import { ApiError, getErrorMessage } from '../../../../lib/api/errors'
import { CONTENT_KIND_LABELS, isSingletonKind, type AnyContentKind } from '../../../../pages/admin/content/kinds'
import { diffPayloads, type FieldLabels } from '../model/diff'
import { issuesFromError, labelForPath, workflowErrorMessage, type PublishIssue } from '../model/issues'

/* 「發布變更」畫面用的文字整理（純函式） */

/** 清單上的名稱：單筆內容（首頁、宮廟、網站設定）用區塊名稱，其他用標題 */
export function pendingItemTitle(item: { kind: AnyContentKind; title: string }): string {
  if (isSingletonKind(item.kind)) return CONTENT_KIND_LABELS[item.kind]
  return item.title.trim() || '未命名'
}

const RAW_PATH = /^[\w.*-]+$/

/**
 * 改了哪些欄位：取逐欄差異的欄位名稱（清單裡的第幾項歸到同一個欄位），不重複。
 * 差異比對不列排列順序（由「發布排序」管理），只改了順序時另外標示。
 */
export function changedFieldNames(before: unknown, after: unknown, labels: FieldLabels): string[] {
  const names = new Set<string>()
  for (const diff of diffPayloads(before, after, labels)) {
    const label = labelForPath(diff.path, labels)
    // 找不到欄位名稱時不顯示程式用的欄位路徑
    names.add(label === diff.path && RAW_PATH.test(label) ? '其他設定' : label)
  }
  if (!names.size && isRecord(before) && isRecord(after) && before.sortOrder !== after.sortOrder) names.add(labels.sortOrder ?? '排列順序')
  return [...names]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 「改了：標題、日期、封面圖片」；欄位太多時只列前幾個 */
export function changeSummaryText(names: readonly string[], max = 5): string {
  if (!names.length) return '與公開版本相比沒有看得出來的差異'
  const shown = names.slice(0, max).join('、')
  return names.length > max ? `改了：${shown}等 ${names.length} 個欄位` : `改了：${shown}`
}

/** 發布失敗的原因：被檢查擋下時列出項目，其他錯誤給一句說明 */
export function publishFailure(error: unknown, labels: FieldLabels): { message: string; issues: PublishIssue[] | null } {
  if (error instanceof ApiError && error.code === 'EDIT_CONFLICT') {
    return { message: '剛剛有人修改了這一項，這次沒有發布。請重新整理這一頁，確認最新內容後再發布。', issues: null }
  }
  const issues = issuesFromError(error, labels)
  if (issues) return { message: '發布前檢查沒有通過，請先處理：', issues }
  return { message: workflowErrorMessage(error, true) || getErrorMessage(error), issues: null }
}
