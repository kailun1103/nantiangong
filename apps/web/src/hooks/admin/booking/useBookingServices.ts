import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchBookingService, fetchBookingServices, updateBookingService, type BookingServiceUpdatePayload } from './api'
import { bookingKeys } from './keys'

/** 後台服務預約設定（含未發布、停用的服務） */
export function useBookingServices() {
  return useQuery({
    queryKey: bookingKeys.serviceList,
    enabled: !import.meta.env.VITE_PRIVATE_PREVIEW,
    queryFn: ({ signal }) => fetchBookingServices(signal),
  })
}

export function useBookingService(id: string) {
  return useQuery({
    queryKey: bookingKeys.service(id),
    queryFn: ({ signal }) => fetchBookingService(id, signal),
  })
}

export function useUpdateBookingService(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: BookingServiceUpdatePayload) => updateBookingService(id, payload),
    onSuccess: async (service) => {
      queryClient.setQueryData(bookingKeys.service(id), service)
      await queryClient.invalidateQueries({
        queryKey: bookingKeys.all,
        predicate: (query) => query.queryKey[2] !== 'detail' || query.queryKey[3] !== id,
      })
    },
  })
}

/** 版本衝突時重新取得服務設定 */
export function useRefreshBookingService(id: string) {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: bookingKeys.service(id) })
}
