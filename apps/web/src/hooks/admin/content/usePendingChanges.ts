import { queryOptions, useMutation, useQueries, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { isUnauthenticated } from '../../../lib/api/errors'
import type { ApiContentKind } from '../../../pages/admin/content/kinds'
import { fetchAllContent, fetchContentEntry, fetchPublishCheck, publishContent, type ContentListQuery } from './api'
import { contentKeys } from './keys'
import type { ContentListItem } from './parse'
import { DISPLAY_ORDER, isPendingChange, isWithdrawn, runPublishBatch, type RunItem, type RunProgress } from './publishPlan'

/*
 * 「發布變更」的查詢：
 * - 各種內容各一個列表請求（只取有未發布修改的），頂列的數字與「發布變更」頁共用；
 * - 列表 key 放在該種類的列表 key 底下（['content', kind, 'list', ...]）：
 *   編輯頁存檔、新增、發布、下架等既有的列表失效處理都會讓這裡重新取得；
 * - 切回視窗時一律重新取得（可能在別的分頁或裝置改過）。
 */

const PENDING_LIST_QUERY: ContentListQuery = { hasUnpublishedChanges: true, sort: 'updatedAt', order: 'desc' }

export function pendingListQuery(kind: ApiContentKind) {
  return queryOptions({
    queryKey: [...contentKeys.lists(kind), 'pending-changes'] as const,
    queryFn: ({ signal }) => fetchAllContent(kind, PENDING_LIST_QUERY, signal),
    refetchOnWindowFocus: 'always',
  })
}

export interface PendingChanges {
  /** 列入「發布變更」的項目（依後台選單的種類順序，同種類最近修改的在前） */
  items: ContentListItem[]
  /** 有修改但目前下架中的項目：不列入，用來說明引用為什麼不能一起發布 */
  withdrawn: ContentListItem[]
}

export interface PendingChangesResult {
  data: PendingChanges | undefined
  error: unknown
  isFetching: boolean
  refetch: () => void
}

function allLists(results: UseQueryResult<ContentListItem[]>[]): ContentListItem[] | undefined {
  const items: ContentListItem[] = []
  for (const result of results) {
    if (!result.data) return undefined
    items.push(...result.data)
  }
  return items
}

/* combine 放在模組層級（參考不變），結果才會在查詢沒有變化時沿用 */
function combinePending(results: UseQueryResult<ContentListItem[]>[]): PendingChangesResult {
  const items = allLists(results)
  return {
    data: items && {
      items: items.filter(isPendingChange),
      withdrawn: items.filter((item) => !item.status.archived && isWithdrawn(item.status)),
    },
    error: results.find((result) => result.error)?.error ?? null,
    isFetching: results.some((result) => result.isFetching),
    refetch: () => {
      for (const result of results) void result.refetch()
    },
  }
}

function combineCount(results: UseQueryResult<ContentListItem[]>[]): number | undefined {
  return allLists(results)?.filter(isPendingChange).length
}

/** 所有還沒發布的修改（不含封存、下架中的內容） */
export function usePendingChanges(): PendingChangesResult {
  return useQueries({ queries: DISPLAY_ORDER.map(pendingListQuery), combine: combinePending })
}

/** 待發布的項目數；還在載入或載入失敗時為 undefined */
export function usePendingChangeCount(): number | undefined {
  return useQueries({ queries: DISPLAY_ORDER.map(pendingListQuery), combine: combineCount })
}

/**
 * 每一筆的內容（比對修改前後、找出引用）與發布前檢查。
 * - 內容以草稿版本為 key：同一個版本的草稿與公開版本不會變（存檔、發布、下架都會讓版本前進）；
 * - 檢查結果會受其他內容影響（引用、圖片），每次開啟頁面、切回視窗與內容變更後都重新檢查；
 * - checks 為 false（沒有發布權限）時不檢查。
 */
export function usePendingEntries(items: readonly ContentListItem[], options: { checks: boolean }) {
  const details = useQueries({
    queries: items.map((item) => ({
      queryKey: [...contentKeys.detail(item.apiKind, item.id), 'version', item.draftVersion] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchContentEntry(item.apiKind, item.id, signal),
      staleTime: Infinity,
    })),
  })
  const checks = useQueries({
    queries: items.map((item) => ({
      queryKey: ['content', item.apiKind, 'publish-check', item.id, item.draftVersion] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchPublishCheck(item.apiKind, item.id, signal),
      enabled: options.checks,
      staleTime: 0,
    })),
  })
  return { details, checks }
}

/**
 * 依序發布勾選的項目（見 runPublishBatch）。登入失效時整批停止，交給共用的登入失效處理；
 * 結束後所有內容快取重新取得：發布成功的項目從清單消失，引用選單與檢查結果一併更新。
 */
export function usePublishBatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ items, onProgress }: { items: RunItem[]; onProgress?: (progress: RunProgress) => void }) =>
      runPublishBatch(items, (item) => publishContent(item.apiKind, item.id, item.expectedVersion), { onProgress, abort: isUnauthenticated }),
    // 不等重新取得完成：結果先顯示，清單隨後更新
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: contentKeys.all })
    },
  })
}
