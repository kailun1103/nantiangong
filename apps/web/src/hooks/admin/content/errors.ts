import { ApiError, toApiError } from '../../../lib/api/errors'
import type { ApiContentKind } from '../../../pages/admin/content/kinds'

/*
 * 內容端點的錯誤：除共用欄位外，可能附帶
 * - current：EDIT_CONFLICT 時伺服器最新的草稿與狀態；
 * - references：CONTENT_IN_USE 時需要先更新的公開引用來源；
 * - futureActiveAppointments：服務下架／封存時目前的未來有效預約數；
 * - issues：PUBLISH_BLOCKED 時的發布前檢查清單。
 * 共用的 toApiError 只保留扁平的 fieldErrors；內容 API 的 fieldErrors 是巢狀（{ payload: { title: [...] } }），
 * 這裡攤平成 'payload.title' 形式。
 */

export interface ContentReference {
  entryId: string
  kind: ApiContentKind
  title: string
  fieldPath: string
  label: string
}

export interface RawPublishIssue {
  path: string
  category: string
  message: string
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const API_KINDS: readonly ApiContentKind[] = ['HOME', 'TEMPLE', 'SITE_SETTINGS', 'SERVICE', 'EVENT', 'DEITY', 'PRIEST']

function isApiKind(value: unknown): value is ApiContentKind {
  return API_KINDS.some((kind) => kind === value)
}

/** 巢狀 fieldErrors → { 'payload.title': '訊息' }（每個欄位取第一則） */
export function flattenFieldErrors(value: unknown, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  if (Array.isArray(value)) {
    // [{ field|path, message }] 或 [訊息…]
    for (const item of value) {
      if (typeof item === 'string') {
        if (prefix && result[prefix] === undefined) result[prefix] = item
      } else if (isRecord(item) && typeof item.message === 'string') {
        const field = typeof item.field === 'string' ? item.field : typeof item.path === 'string' ? item.path : ''
        const key = [prefix, field].filter(Boolean).join('.')
        if (key && result[key] === undefined) result[key] = item.message
      }
    }
    return result
  }
  if (!isRecord(value)) {
    if (typeof value === 'string' && prefix) result[prefix] = value
    return result
  }
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key
    for (const [childPath, message] of Object.entries(flattenFieldErrors(child, path))) {
      if (result[childPath] === undefined) result[childPath] = message
    }
  }
  return result
}

function readReferences(value: unknown): ContentReference[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): ContentReference[] =>
    isRecord(item) &&
    typeof item.entryId === 'string' &&
    isApiKind(item.kind) &&
    typeof item.title === 'string' &&
    typeof item.fieldPath === 'string' &&
    typeof item.label === 'string'
      ? [{ entryId: item.entryId, kind: item.kind, title: item.title, fieldPath: item.fieldPath, label: item.label }]
      : [],
  )
}

function readIssues(value: unknown): RawPublishIssue[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): RawPublishIssue[] =>
    isRecord(item) && typeof item.path === 'string' && typeof item.message === 'string'
      ? [{ path: item.path, category: typeof item.category === 'string' ? item.category : '', message: item.message }]
      : [],
  )
}

export class ContentApiError extends ApiError {
  /** EDIT_CONFLICT：伺服器目前的詳細資料（未驗證的原始 JSON，由呼叫端轉換） */
  readonly current: unknown
  readonly references: ContentReference[]
  readonly futureActiveAppointments: number | null
  readonly issues: RawPublishIssue[]

  constructor(source: ApiError, body: JsonRecord | null) {
    super({
      status: source.status,
      code: source.code,
      message: source.message,
      fieldErrors: body ? { ...source.fieldErrors, ...flattenFieldErrors(body.fieldErrors) } : source.fieldErrors,
      requestId: source.requestId,
    })
    this.name = 'ContentApiError'
    // NestJS 把附加資訊攤平在 error 上；私人預覽站（Cloudflare Worker）放在 error.details 裡
    const details = body && isRecord(body.details) ? body.details : null
    const extra = (key: string) => body?.[key] ?? details?.[key]
    this.current = extra('current') ?? null
    this.references = readReferences(extra('references'))
    const appointments = extra('futureActiveAppointments')
    this.futureActiveAppointments = typeof appointments === 'number' ? appointments : null
    this.issues = readIssues(extra('issues'))
  }
}

/** 錯誤回應 → ContentApiError（保留內容端點的附加資訊） */
export function toContentApiError(response: Response, body: unknown): ContentApiError {
  const base = toApiError(response, body)
  const error = isRecord(body) && isRecord(body.error) ? body.error : null
  return new ContentApiError(base, error)
}

/** 草稿版本衝突（409 EDIT_CONFLICT）：其他人已更新草稿，或發布等操作讓 version 前進 */
export function isEditConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'EDIT_CONFLICT'
}
