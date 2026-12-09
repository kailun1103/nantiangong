import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  copySlot,
  createSlot,
  fetchSlot,
  fetchSlots,
  updateSlot,
  type SlotCopyPayload,
  type SlotListQuery,
  type SlotUpdatePayload,
} from './api'
import { bookingKeys } from './keys'
import type { CreateSlotInput } from './types'

/** 指定日期範圍內的時段（日曆、列表、改期選時段共用） */
export function useSlotList(query: SlotListQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: bookingKeys.slotList({ ...query }),
    queryFn: ({ signal }) => fetchSlots(query, signal),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

export function useSlot(id: string) {
  return useQuery({
    queryKey: bookingKeys.slot(id),
    queryFn: ({ signal }) => fetchSlot(id, signal),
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
