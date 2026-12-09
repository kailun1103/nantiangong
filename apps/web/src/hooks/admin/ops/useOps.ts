import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  fetchAuditActors,
  fetchAuditLogs,
  fetchMaintenanceRuns,
  type AuditLogQuery,
  type MaintenanceRunQuery,
} from './api'

/*
 * ops 領域的 Query key；第一段固定為 'ops'，與其他領域區隔。
 * 紀錄只會由其他操作新增，不需要在這裡失效；靠 staleTime 與重新整理取得最新資料。
 */
export const opsKeys = {
  all: ['ops'] as const,
  auditList: (query: AuditLogQuery) => ['ops', 'audit-logs', 'list', query] as const,
  auditActors: ['ops', 'audit-logs', 'actors'] as const,
  maintenanceRuns: (query: MaintenanceRunQuery) => ['ops', 'maintenance-runs', query] as const,
}

/** 操作紀錄列表；換頁或改篩選時保留上一頁資料 */
export function useAuditLogs(query: AuditLogQuery) {
  return useQuery({
    queryKey: opsKeys.auditList(query),
    queryFn: ({ signal }) => fetchAuditLogs(query, signal),
    placeholderData: keepPreviousData,
  })
}

/** 篩選用的操作者清單（只含出現在可見紀錄中的帳號） */
export function useAuditActors() {
  return useQuery({
    queryKey: opsKeys.auditActors,
    queryFn: ({ signal }) => fetchAuditActors(signal),
    staleTime: 5 * 60_000,
  })
}

/** 維護紀錄；有執行中的作業時每 5 秒更新一次 */
export function useMaintenanceRuns(query: MaintenanceRunQuery) {
  return useQuery({
    queryKey: opsKeys.maintenanceRuns(query),
    queryFn: ({ signal }) => fetchMaintenanceRuns(query, signal),
    placeholderData: keepPreviousData,
    refetchInterval: (current) =>
      current.state.data?.items.some((run) => run.status === 'RUNNING' && !run.interrupted) ? 5_000 : false,
  })
}
