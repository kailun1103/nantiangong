import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  batchCreateSlots,
  bulkDeleteSlots,
  copySlot,
  createSlot,
  deleteSlot,
  fetchSlot,
  fetchSlots,
  updateSlot,
  type SlotCopyPayload,
  type SlotListQuery,
  type SlotUpdatePayload,
} from './api'
import { bookingKeys } from './keys'
import type { BatchCreateSlotsInput, CreateSlotInput } from './types'

/** 指定日期範圍內的時段（日曆、列表、改期選時段共用） */
export function useSlotList(query: SlotListQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: bookingKeys.slotList({ ...query }),
    queryFn: ({ signal }) => fetchSlots(query, signal),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

export function useSlot(id: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: bookingKeys.slot(id),
    queryFn: ({ signal }) => fetchSlot(id, signal),
    enabled: (options.enabled ?? true) && Boolean(id),
  })
}

/** 時段變更會影響名額與可預約狀態：總覽、時段、服務設定一起重新取得 */
function useInvalidateBooking() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: bookingKeys.all })
}

export function useCreateSlot() {
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: (input: CreateSlotInput) => createSlot(input),
    onSuccess: () => invalidate(),
  })
}

export function useUpdateSlot(id: string) {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: (payload: SlotUpdatePayload) => updateSlot(id, payload),
    onSuccess: async (slot) => {
      queryClient.setQueryData(bookingKeys.slot(id), slot)
      await invalidate()
    },
  })
}

/** 修改任一時段（payload 帶 expectedVersion）；日曆上的快速開關、名額與復原共用 */
export function usePatchSlot() {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: SlotUpdatePayload }) => updateSlot(id, payload),
    onSuccess: async (slot) => {
      queryClient.setQueryData(bookingKeys.slot(slot.id), slot)
      await invalidate()
    },
  })
}

/** 刪除時段（只有沒有預約紀錄的時段可以刪） */
export function useDeleteSlot() {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: ({ id, expectedVersion }: { id: string; expectedVersion: number }) => deleteSlot(id, expectedVersion),
    onSuccess: async (_result, { id }) => {
      queryClient.removeQueries({ queryKey: bookingKeys.slot(id), exact: true })
      await invalidate()
    },
  })
}

/** 一次刪除多個時段（復原新增用）；回傳刪除與略過的清單 */
export function useBulkDeleteSlots() {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: (slotIds: string[]) => bulkDeleteSlots(slotIds),
    onSuccess: async (result) => {
      for (const id of result.deletedIds) queryClient.removeQueries({ queryKey: bookingKeys.slot(id), exact: true })
      await invalidate()
    },
  })
}

/** 快速排一天的設定；dryRun 由 hook 決定（建立一律 false、預覽一律 true） */
export type SlotBatchInput = Omit<BatchCreateSlotsInput, 'dryRun'> & { dryRun?: boolean }

function withoutDryRun(input: SlotBatchInput): Omit<BatchCreateSlotsInput, 'dryRun'> {
  const rest = { ...input }
  delete rest.dryRun
  return rest
}

/** 快速排一天：建立 */
export function useBatchCreateSlots() {
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: (input: SlotBatchInput) => batchCreateSlots({ ...withoutDryRun(input), dryRun: false }),
    onSuccess: (result) => {
      if (result.okCount > 0) void invalidate()
    },
  })
}

/**
 * 快速排一天的預覽（dryRun，不寫入）：由後端逐段檢查是否已過、是否與時段或內部行程重疊。
 * input 為 null（或沒有任何一段）時不查詢。key 在 bookingKeys.slots 之下，時段有變更時一起重新檢查。
 */
export function useSlotBatchPreview(input: SlotBatchInput | null) {
  const body = input ? withoutDryRun(input) : null
  return useQuery({
    queryKey: [...bookingKeys.slots, 'batch-preview', body] as const,
    queryFn: () => {
      if (!body) throw new Error('沒有要預覽的時段')
      return batchCreateSlots({ ...body, dryRun: true })
    },
    enabled: body !== null && body.items.length > 0,
    placeholderData: keepPreviousData,
  })
}

/**
 * 複製時段的預覽（dryRun，不寫入）：由後端逐筆檢查日期是否已過、是否與既有時段重疊。
 * key 在 bookingKeys.slots 之下，時段有變更時一起重新檢查。
 */
export function useSlotCopyPreview(sourceSlotId: string, targetDates: string[]) {
  return useQuery({
    queryKey: [...bookingKeys.slots, 'copy-preview', sourceSlotId, targetDates] as const,
    queryFn: () => copySlot({ sourceSlotIds: [sourceSlotId], targetDates, dryRun: true }),
    enabled: targetDates.length > 0,
    placeholderData: keepPreviousData,
  })
}

/** 多個來源時段的複製預覽（複製這一天）；沒有來源或目標時不查詢 */
export function useSlotsCopyPreview(sourceSlotIds: string[], targetDates: string[]) {
  return useQuery({
    queryKey: [...bookingKeys.slots, 'copy-preview', 'many', sourceSlotIds, targetDates] as const,
    queryFn: () => copySlot({ sourceSlotIds, targetDates, dryRun: true }),
    enabled: sourceSlotIds.length > 0 && targetDates.length > 0,
    placeholderData: keepPreviousData,
  })
}

export function useCopySlot() {
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: (payload: SlotCopyPayload) => copySlot(payload),
    onSuccess: (result) => {
      if (!result.dryRun && result.okCount > 0) void invalidate()
    },
  })
}

/** 版本衝突時重新取得時段詳細 */
export function useRefreshSlot(id: string) {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: bookingKeys.slot(id) })
}
