import { useMemo } from 'react'
import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { ContentEntryApi } from '../../../components/admin/content/model/api'
import type { ContentEntryView } from '../../../components/admin/content/model/entry'
import type { EditorValue, PayloadByApiKind } from '../../../components/admin/content/model/payloads'
import type { FieldLabels } from '../../../components/admin/content/model/diff'
import type { ApiContentKind } from '../../../pages/admin/content/kinds'
import type { DraftSaveRequest } from './draftSaveQueue'
import {
  archiveContent,
  createContent,
  deleteContent,
  duplicateContent,
  fetchContentEntry,
  fetchAllContent,
  fetchContentList,
  fetchImpact,
  fetchPublishCheck,
  fetchRevision,
  fetchRevisions,
  publishContent,
  publishOrder,
  restoreRevision,
  saveContentDraft,
  submitContent,
  unarchiveContent,
  unpublishContent,
  type ContentListQuery,
} from './api'
import { mediaKeys } from '../media/keys'
import { contentKeys } from './keys'
import { parseImpact, parsePublishCheck } from './parse'

/* 內容領域的查詢與變更；變更成功後更新詳細快取，並讓列表與待審清單重新取得 */

export function contentEntryQuery<K extends ApiContentKind>(kind: K, id: string) {
  return queryOptions({
    queryKey: contentKeys.detail(kind, id),
    queryFn: ({ signal }) => fetchContentEntry(kind, id, signal),
  })
}

/** 單筆內容；單筆種類（HOME 等）的 id 用 'singleton' */
export function useContentEntry<K extends ApiContentKind>(kind: K, id: string) {
  return useQuery(contentEntryQuery(kind, id))
}

export function useContentList(kind: ApiContentKind, query: ContentListQuery) {
  return useQuery({
    queryKey: contentKeys.list(kind, query),
    queryFn: ({ signal }) => fetchContentList(kind, query, signal),
    placeholderData: keepPreviousData,
  })
}

/** 列表、待審與引用選單的快取都可能受影響 */
function invalidateCollections(queryClient: QueryClient, kind: ApiContentKind) {
  void queryClient.invalidateQueries({ queryKey: contentKeys.lists(kind) })
  void queryClient.invalidateQueries({ queryKey: contentKeys.review })
  void queryClient.invalidateQueries({ queryKey: ['content', kind, 'options'] })
  void queryClient.invalidateQueries({ queryKey: ['content', kind, 'revisions'] })
}

function storeEntry<K extends ApiContentKind>(queryClient: QueryClient, kind: K, queryId: string, entry: ContentEntryView<PayloadByApiKind[K]>) {
  queryClient.setQueryData(contentEntryQuery(kind, queryId).queryKey, entry)
  if (queryId !== entry.id) queryClient.setQueryData(contentEntryQuery(kind, entry.id).queryKey, entry)
}

interface UnpublishInput {
  expectedVersion: number
  reason: string
  confirmedActiveAppointments: number | null
}

/**
 * 編輯頁對單筆內容的操作（ContentEditor 使用）。
 * 透過 useMutation 執行，401 由 QueryClient 統一處理登入失效；成功後更新快取。
 * @param queryId 載入時使用的 id（單筆種類為 'singleton'）
 */
export function useContentEntryApi<K extends ApiContentKind>(
  kind: K,
  queryId: string,
  entry: Pick<ContentEntryView<unknown>, 'id' | 'slugEditable' | 'singleton'>,
  labels: FieldLabels,
): ContentEntryApi<PayloadByApiKind[K]> {
  const queryClient = useQueryClient()
  const { id, slugEditable, singleton } = entry
  const sendSlug = slugEditable && !singleton

  const apply = (updated: ContentEntryView<PayloadByApiKind[K]>) => {
    storeEntry(queryClient, kind, queryId, updated)
    invalidateCollections(queryClient, kind)
  }

  const save = useMutation({
    mutationFn: (request: DraftSaveRequest<EditorValue<PayloadByApiKind[K]>>) => saveContentDraft(kind, id, request, { sendSlug }),
    onSuccess: apply,
  })
  const submit = useMutation({ mutationFn: (version: number) => submitContent(kind, id, version), onSuccess: apply })
  const publish = useMutation({
    mutationFn: (version: number) => publishContent(kind, id, version),
    onSuccess: (outcome) => {
      apply(outcome.entry)
      // 公開內容改變：引用選單等也要更新
      void queryClient.invalidateQueries({ queryKey: contentKeys.all })
    },
  })
  const unpublish = useMutation({
    mutationFn: (input: UnpublishInput) => unpublishContent(kind, id, input),
    onSuccess: apply,
  })
  const archive = useMutation({
    mutationFn: (input: UnpublishInput) => archiveContent(kind, id, input),
    onSuccess: apply,
  })
  const unarchive = useMutation({ mutationFn: (version: number) => unarchiveContent(kind, id, version), onSuccess: apply })

  const saveDraft = save.mutateAsync
  const submitAsync = submit.mutateAsync
  const publishAsync = publish.mutateAsync
  const unpublishAsync = unpublish.mutateAsync
  const archiveAsync = archive.mutateAsync
  const unarchiveAsync = unarchive.mutateAsync

  return useMemo(
    (): ContentEntryApi<PayloadByApiKind[K]> => ({
      saveDraft,
      fetchLatest: () => queryClient.fetchQuery({ ...contentEntryQuery(kind, queryId), staleTime: 0 }),
      publishCheck: async () =>
        parsePublishCheck(
          await queryClient.fetchQuery({
            queryKey: ['content', kind, 'publish-check', id],
            queryFn: ({ signal }) => fetchPublishCheck(kind, id, signal),
            staleTime: 0,
            gcTime: 0,
          }),
          labels,
        ),
      impact: async () =>
        parseImpact(
          await queryClient.fetchQuery({
            queryKey: ['content', kind, 'impact', id],
            queryFn: ({ signal }) => fetchImpact(kind, id, signal),
            staleTime: 0,
            gcTime: 0,
          }),
        ),
      submit: submitAsync,
      publish: publishAsync,
      unpublish: (expectedVersion, reason, confirmedActiveAppointments) => unpublishAsync({ expectedVersion, reason, confirmedActiveAppointments }),
      archive: (expectedVersion, reason, confirmedActiveAppointments) => archiveAsync({ expectedVersion, reason, confirmedActiveAppointments }),
      unarchive: unarchiveAsync,
    }),
    [saveDraft, submitAsync, publishAsync, unpublishAsync, archiveAsync, unarchiveAsync, queryClient, kind, queryId, id, labels],
  )
}

/** 新增草稿 */
export function useCreateContent<K extends ApiContentKind>(kind: K) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { slug?: string; payload: PayloadByApiKind[K] }) => createContent(kind, input),
    onSuccess: (entry) => {
      storeEntry(queryClient, kind, entry.id, entry)
      invalidateCollections(queryClient, kind)
    },
  })
}

/** 複製為新草稿 */
export function useDuplicateContent<K extends ApiContentKind>(kind: K) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => duplicateContent(kind, id),
    onSuccess: (entry) => {
      storeEntry(queryClient, kind, entry.id, entry)
      invalidateCollections(queryClient, kind)
    },
  })
}

/** 永久刪除從未發布過的內容（主管）；expectedVersion 為列表上的草稿版本 */
export function useDeleteContent(kind: ApiContentKind) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { id: string; expectedVersion: number }) => deleteContent(kind, input.id, input.expectedVersion),
    onSuccess: (_result, { id }) => {
      // 這筆已不存在：直接移除詳細與版本快取，不重新取得（只會得到 404）
      queryClient.removeQueries({ queryKey: contentKeys.detail(kind, id) })
      queryClient.removeQueries({ queryKey: contentKeys.revisions(kind, id) })
      queryClient.removeQueries({ queryKey: ['content', kind, 'revision', id] })
      invalidateCollections(queryClient, kind)
      // 這筆內容用到的照片少了使用位置（媒體庫的使用位置、使用中篩選）
      void queryClient.invalidateQueries({ queryKey: mediaKeys.all })
    },
  })
}

/** 發布排序（主管） */
export function usePublishOrder(kind: ApiContentKind) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (items: Array<{ id: string; expectedVersion: number }>) => publishOrder(kind, items),
    onSuccess: () => {
      // 每筆的 version 都前進了：詳細快取一併作廢
      void queryClient.invalidateQueries({ queryKey: ['content', kind] })
      void queryClient.invalidateQueries({ queryKey: contentKeys.review })
    },
  })
}

/* ---------- 版本紀錄 ---------- */

export function useRevisions(kind: ApiContentKind, id: string | undefined, page: number, pageSize = 20) {
  return useQuery({
    queryKey: [...contentKeys.revisions(kind, id ?? ''), page, pageSize],
    queryFn: ({ signal }) => fetchRevisions(kind, id ?? '', page, pageSize, signal),
    enabled: Boolean(id),
    placeholderData: keepPreviousData,
  })
}

export function useRevision<K extends ApiContentKind>(kind: K, id: string | undefined, revisionId: string | null) {
  return useQuery({
    queryKey: contentKeys.revision(kind, id ?? '', revisionId ?? ''),
    queryFn: ({ signal }) => fetchRevision(kind, id ?? '', revisionId ?? '', signal),
    enabled: Boolean(id && revisionId),
    staleTime: Infinity,
  })
}

/** 還原版本為新草稿（主管） */
export function useRestoreRevision<K extends ApiContentKind>(kind: K, queryId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { id: string; expectedVersion: number; revisionId: string }) =>
      restoreRevision(kind, input.id, { expectedVersion: input.expectedVersion, revisionId: input.revisionId }),
    onSuccess: (entry) => {
      storeEntry(queryClient, kind, queryId, entry)
      invalidateCollections(queryClient, kind)
      void queryClient.invalidateQueries({ queryKey: contentKeys.revisions(kind, entry.id) })
    },
  })
}

/* ---------- 待審 ---------- */

const REVIEW_KINDS: readonly ApiContentKind[] = ['HOME', 'TEMPLE', 'SITE_SETTINGS', 'EVENT', 'SERVICE', 'DEITY', 'PRIEST']

/** 各種內容的待審項目（送審版本即目前草稿），依最後編輯時間由舊到新 */
export function useReviewQueue() {
  return useQuery({
    queryKey: contentKeys.review,
    queryFn: async ({ signal }) => {
      const lists = await Promise.all(
        REVIEW_KINDS.map((kind) => fetchAllContent(kind, { pendingReview: true, sort: 'updatedAt', order: 'asc' }, signal, 2)),
      )
      return lists.flat().sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    },
  })
}

/** 從待審清單發布（主管）；expectedVersion 為送審時的草稿版本 */
export function usePublishFromReview<K extends ApiContentKind>(kind: K) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { id: string; expectedVersion: number }) => publishContent(kind, input.id, input.expectedVersion),
    onSuccess: (outcome) => {
      storeEntry(queryClient, kind, outcome.entry.id, outcome.entry)
      void queryClient.invalidateQueries({ queryKey: contentKeys.all })
    },
  })
}
