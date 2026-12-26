import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  changeAppointmentStatus,
  eraseAppointment,
  fetchAppointment,
  fetchAppointmentLogs,
  fetchAppointments,
  rescheduleAppointment,
  updateAppointmentNotes,
  type ErasePayload,
  type ReschedulePayload,
  type StatusChangePayload,
  type NotesPayload,
} from './api'
import { bookingKeys } from './keys'
import type { AppointmentDetail } from './types'

/** 預約列表；換頁或改篩選時保留上一頁資料，避免畫面跳回載入狀態 */
export function useAppointmentList(query: Record<string, string | number>) {
  return useQuery({
    queryKey: bookingKeys.appointmentList(query),
    queryFn: ({ signal }) => fetchAppointments(query, signal),
    placeholderData: keepPreviousData,
  })
}

export function useAppointment(id: string) {
  return useQuery({
    queryKey: bookingKeys.appointment(id),
    queryFn: ({ signal }) => fetchAppointment(id, signal),
  })
}

export function useAppointmentLogs(id: string) {
  return useQuery({
    queryKey: bookingKeys.appointmentLogs(id),
    queryFn: ({ signal }) => fetchAppointmentLogs(id, signal),
  })
}

/**
 * 預約變更成功後：以回應更新詳細頁，並讓總覽、列表、時段（名額）與紀錄重新取得。
 * 失敗不更新任何快取（不先顯示完成再回滾）。
 */
function useAppointmentMutation<P>(id: string, mutationFn: (id: string, payload: P) => Promise<AppointmentDetail>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: P) => mutationFn(id, payload),
    onSuccess: async (detail) => {
      queryClient.setQueryData(bookingKeys.appointment(id), detail)
      await queryClient.invalidateQueries({
        queryKey: bookingKeys.all,
        predicate: (query) => query.queryKey[2] !== 'detail' || query.queryKey[3] !== id,
      })
    },
  })
}

export function useChangeAppointmentStatus(id: string) {
  return useAppointmentMutation<StatusChangePayload>(id, changeAppointmentStatus)
}

export function useRescheduleAppointment(id: string) {
  return useAppointmentMutation<ReschedulePayload>(id, rescheduleAppointment)
}

export function useEraseAppointment(id: string) {
  return useAppointmentMutation<ErasePayload>(id, eraseAppointment)
}

export function useUpdateAppointmentNotes(id: string) {
  return useAppointmentMutation<NotesPayload>(id, updateAppointmentNotes)
}

/** 版本衝突或狀態已被他人變更時：重新取得詳細與紀錄 */
export function useRefreshAppointment(id: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: bookingKeys.appointment(id) }),
      queryClient.invalidateQueries({ queryKey: bookingKeys.appointmentLogs(id) }),
    ])
}
