import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createInternalSchedule,
  deleteInternalSchedule,
  fetchInternalSchedule,
  fetchInternalSchedules,
  updateInternalSchedule,
  type InternalScheduleListQuery,
} from './api'
import { bookingKeys } from './keys'
import type { CreateInternalScheduleInput, UpdateInternalScheduleInput } from './types'

/*
 * 內部行程（只在後台日曆顯示）。行程會擋住時段的建立，所以變更後以 bookingKeys.all
 * 讓時段、預覽與行程一起重新取得。
 */

/** 指定日期範圍內的內部行程（區間最長 93 天） */
export function useInternalScheduleList(query: InternalScheduleListQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: bookingKeys.scheduleList({ ...query }),
    queryFn: ({ signal }) => fetchInternalSchedules(query, signal),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  })
}

export function useInternalSchedule(id: string | undefined) {
  return useQuery({
    queryKey: bookingKeys.schedule(id ?? ''),
    queryFn: ({ signal }) => fetchInternalSchedule(id ?? '', signal),
    enabled: Boolean(id),
  })
}

function useInvalidateBooking() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: bookingKeys.all })
}

export function useCreateInternalSchedule() {
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: (input: CreateInternalScheduleInput) => createInternalSchedule(input),
    onSuccess: () => invalidate(),
  })
}

export function useUpdateInternalSchedule() {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateInternalScheduleInput }) => updateInternalSchedule(id, payload),
    onSuccess: async (schedule) => {
      queryClient.setQueryData(bookingKeys.schedule(schedule.id), schedule)
      await invalidate()
    },
  })
}

export function useDeleteInternalSchedule() {
  const queryClient = useQueryClient()
  const invalidate = useInvalidateBooking()
  return useMutation({
    mutationFn: ({ id, expectedVersion }: { id: string; expectedVersion: number }) => deleteInternalSchedule(id, expectedVersion),
    onSuccess: async (_result, { id }) => {
      queryClient.removeQueries({ queryKey: bookingKeys.schedule(id), exact: true })
      await invalidate()
    },
  })
}
