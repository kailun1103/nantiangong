import type { ApiSchemas, paths } from '@nantiangong/contracts'
import { apiClient } from '../../../lib/api/client'
import { unwrap } from '../../../lib/api/result'

/*
 * ops 領域的 API 呼叫（型別來自 @nantiangong/contracts）：操作紀錄與維護紀錄都是唯讀。
 * 失敗一律丟 ApiError／NetworkError，由 QueryState 顯示；不在這裡吞錯。
 */

export type AuditLog = ApiSchemas['AuditLogDto']
export type AuditActor = ApiSchemas['AuditActorDto']
export type AuditCategory = ApiSchemas['AuditCategory']
export type AuditLogQuery = NonNullable<paths['/api/v1/admin/audit-logs']['get']['parameters']['query']>
export type MaintenanceRun = ApiSchemas['MaintenanceRunDto']
export type MaintenanceKind = ApiSchemas['MaintenanceKind']
export type MaintenanceStatus = ApiSchemas['MaintenanceStatus']
export type MaintenanceRunQuery = NonNullable<paths['/api/v1/admin/maintenance/runs']['get']['parameters']['query']>

export interface PagedList<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export async function fetchAuditLogs(query: AuditLogQuery, signal?: AbortSignal): Promise<PagedList<AuditLog>> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/audit-logs', { params: { query }, signal }))
  return { items: body.data, total: body.meta.total, page: body.meta.page, pageSize: body.meta.pageSize }
}

export async function fetchAuditActors(signal?: AbortSignal): Promise<AuditActor[]> {
  return (await unwrap(apiClient.GET('/api/v1/admin/audit-logs/actors', { signal }))).data
}

export async function fetchMaintenanceRuns(
  query: MaintenanceRunQuery,
  signal?: AbortSignal,
): Promise<PagedList<MaintenanceRun>> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/maintenance/runs', { params: { query }, signal }))
  return { items: body.data, total: body.meta.total, page: body.meta.page, pageSize: body.meta.pageSize }
}
