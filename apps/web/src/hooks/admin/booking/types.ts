import type { components } from '@nantiangong/contracts'

/*
 * 後台預約畫面使用的資料型別，直接取自 API 契約（@nantiangong/contracts，由後端 DTO 產生）。
 * 時間點為 ISO 字串（UTC）；date 為台北曆日 YYYY-MM-DD；startTime／endTime 為台北時分 HH:mm。
 */

type Schemas = components['schemas']

export type AppointmentStatus = Schemas['AppointmentStatus']
export type AppointmentTargetStatus = Schemas['AppointmentTargetStatus']
export type AppointmentLogAction = Schemas['AppointmentLogAction']
export type AppointmentListItem = Schemas['AppointmentListItemDto']
export type AppointmentDetail = Schemas['AppointmentDetailDto']
export type AppointmentLog = Schemas['AppointmentLogDto']
export type AppointmentSlotRef = Schemas['AppointmentSlotRefDto']
export type PaginationMeta = Schemas['PaginationMetaDto']

export type AdminSlot = Schemas['AdminSlotDto']
export type AdminSlotDetail = Schemas['AdminSlotDetailDto']
export type SlotActiveAppointment = Schemas['SlotActiveAppointmentDto']
export type SlotCopyResult = Schemas['SlotCopyResultDto']
export type SlotCopyItem = Schemas['SlotCopyItemDto']
export type SlotCopyItemStatus = Schemas['SlotCopyItemStatus']
export type CreateSlotInput = Schemas['CreateSlotDto']
export type UpdateSlotInput = Schemas['UpdateSlotDto']
export type BatchCreateSlotsInput = Schemas['BatchCreateSlotsDto']
export type SlotBatchResult = Schemas['SlotBatchResultDto']
export type SlotBatchItem = Schemas['SlotBatchItemDto']
export type SlotBulkDeleteResult = Schemas['SlotBulkDeleteResultDto']

/** 內部行程：只在後台日曆顯示；時段不能建立在行程的時間內 */
export type InternalSchedule = Schemas['InternalScheduleDto']
export type CreateInternalScheduleInput = Schemas['CreateInternalScheduleDto']
export type UpdateInternalScheduleInput = Schemas['UpdateInternalScheduleDto']

export type AdminBookingService = Schemas['BookingServiceDto']
export type BookingServicePublicStatus = Schemas['BookingServicePublicStatus']

export type Dashboard = Schemas['DashboardDto']
export type DashboardAppointments = Schemas['DashboardAppointmentsDto']
export type DashboardContent = Schemas['DashboardContentDto']
export type DashboardContentItem = Schemas['DashboardContentItemDto']
export type ContentKind = Schemas['ContentKind']

export interface ListPage<T> {
  items: T[]
  meta: PaginationMeta
}
