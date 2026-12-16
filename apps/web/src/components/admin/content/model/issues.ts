import { ApiError, getErrorMessage, isForbidden } from '../../../../lib/api/errors'
import { ContentApiError, type RawPublishIssue } from '../../../../hooks/admin/content/errors'
import type { FieldLabels } from './diff'

/** 發布前檢查或操作被擋下的項目（必要欄位、媒體處理、失效引用、錯誤連結、仍被引用） */
export interface PublishIssue {
  /** 欄位路徑（可能為空，表示整筆內容） */
  path: string
  label: string
  message: string
}

/** 欄位名稱：完全相符 → 陣列索引改成 * → 逐層往上找（intro.content.2 → intro） */
export function labelForPath(path: string, labels: FieldLabels): string {
  if (!path) return '整筆內容'
  const segments = path.split('.')
  for (let length = segments.length; length > 0; length -= 1) {
    const candidate = segments.slice(0, length).join('.')
    if (labels[candidate]) return labels[candidate]
    const pattern = candidate.replace(/\.\d+(?=\.|$)/g, '.*')
    if (labels[pattern]) return labels[pattern]
  }
  return path
}

export function issuesFromRaw(issues: RawPublishIssue[], labels: FieldLabels): PublishIssue[] {
  return issues.map((issue) => ({ path: issue.path, label: labelForPath(issue.path, labels), message: issue.message }))
}

/** 後端以 fieldErrors 回傳的問題 → 顯示用項目 */
export function issuesFromFieldErrors(fieldErrors: Record<string, string>, labels: FieldLabels): PublishIssue[] {
  return Object.entries(toFormErrors(fieldErrors)).map(([path, message]) => ({ path, label: labelForPath(path, labels), message }))
}

/** 仍被引用（首頁精選、宮廟主祀等），下架／封存前需先更新引用來源 */
export const CONTENT_IN_USE_HINT = '這筆內容仍被官網公開內容引用（例如首頁精選、宮廟主祀）。請先到引用它的頁面改選其他項目並發布，再回來下架或封存。'

export function isContentInUse(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'CONTENT_IN_USE'
}

const BLOCKING_CODES = new Set(['PUBLISH_BLOCKED', 'VALIDATION_ERROR', 'MEDIA_NOT_READY', 'CONTENT_IN_USE'])

/** 發布、下架等被擋下時的錯誤：回傳問題清單（沒有細項時回傳單一訊息）；其他錯誤回 null */
export function issuesFromError(error: unknown, labels: FieldLabels): PublishIssue[] | null {
  if (!(error instanceof ApiError) || !BLOCKING_CODES.has(error.code)) return null
  if (error.code === 'CONTENT_IN_USE') {
    const references = error instanceof ContentApiError ? error.references : []
    return [
      { path: '', label: '仍被引用', message: CONTENT_IN_USE_HINT },
      ...references.map((reference) => ({ path: reference.fieldPath, label: reference.label || '引用來源', message: reference.title })),
    ]
  }
  if (error instanceof ContentApiError && error.issues.length) return issuesFromRaw(error.issues, labels)
  const issues = issuesFromFieldErrors(error.fieldErrors, labels)
  return issues.length ? issues : [{ path: '', label: '整筆內容', message: error.message }]
}

/** 伺服器欄位錯誤 → 表單錯誤：去掉 payload. 前綴（表單欄位路徑以 payload 內為準） */
export function toFormErrors(fieldErrors: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [path, message] of Object.entries(fieldErrors)) {
    const key = path.startsWith('payload.') ? path.slice('payload.'.length) : path
    if (result[key] === undefined) result[key] = message
  }
  return result
}

/** 表單欄位錯誤：只取得某個欄位（含其子路徑的第一則）訊息 */
export function fieldError(errors: Record<string, string>, path: string): string | undefined {
  if (errors[path]) return errors[path]
  const prefix = `${path}.`
  const nested = Object.keys(errors).find((key) => key.startsWith(prefix))
  return nested ? errors[nested] : undefined
}

/** 清單欄位的各項錯誤：'suitableFor.2' → { 2: 訊息 } */
export function itemErrors(errors: Record<string, string>, path: string): Record<number, string> {
  const result: Record<number, string> = {}
  const prefix = `${path}.`
  for (const [key, message] of Object.entries(errors)) {
    if (!key.startsWith(prefix)) continue
    const index = Number(key.slice(prefix.length).split('.')[0])
    if (Number.isInteger(index) && result[index] === undefined) result[index] = message
  }
  return result
}

/** 前端擋下的工作流程操作（例如草稿尚未儲存成功）；訊息直接顯示給使用者 */
export class WorkflowBlockedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WorkflowBlockedError'
  }
}

/** 工作流程操作失敗時給使用者的訊息；supervisorOnly 表示這是管理員（SUPERVISOR）限定的操作 */
export function workflowErrorMessage(error: unknown, supervisorOnly: boolean): string {
  if (error instanceof WorkflowBlockedError) return error.message
  if (isContentInUse(error)) return CONTENT_IN_USE_HINT
  if (isForbidden(error)) {
    return supervisorOnly ? '這項操作限管理員執行，您的帳號沒有權限，請改用管理員帳號。' : '沒有權限執行這個操作。'
  }
  return getErrorMessage(error)
}
