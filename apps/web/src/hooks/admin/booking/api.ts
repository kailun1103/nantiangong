import type { operations } from '@nantiangong/contracts'
import { apiClient } from '../../../lib/api/client'
import { unwrap, unwrapEmpty } from '../../../lib/api/result'
import { fetchFile, type DownloadedFile } from '../../../components/admin/booking/downloadFile'
import type {
  AdminBookingService,
  AdminSlot,
  AdminSlotDetail,
  AppointmentDetail,
  AppointmentListItem,
  AppointmentLog,
  AppointmentStatus,
  AppointmentTargetStatus,
  BatchCreateSlotsInput,
  CreateInternalScheduleInput,
  CreateSlotInput,
  Dashboard,
  InternalSchedule,
  ListPage,
  SlotBatchResult,
  SlotBulkDeleteResult,
  SlotCopyResult,
  UpdateInternalScheduleInput,
  UpdateSlotInput,
} from './types'

/*
 * 後台預約 API（型別來自 @nantiangong/contracts）。
 * 網址查詢字串（使用者可任意修改）在這裡轉成 API 接受的型別，無效值直接忽略，不送出。
 */

/** 匯出單次上限（與 API 的 EXPORT_ROW_LIMIT 相同；超過時 API 回 400） */
export const EXPORT_MAX_ROWS = 5000

export type AppointmentListQuery = NonNullable<operations['adminAppointmentsList']['parameters']['query']>

const STATUSES: readonly AppointmentStatus[] = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'REJECTED']
const SORTS = ['startsAt', 'createdAt', 'updatedAt'] as const
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function isStatus(value: string): value is AppointmentStatus {
  return STATUSES.some((s) => s === value)
}

function isSort(value: string): value is (typeof SORTS)[number] {
  return SORTS.some((s) => s === value)
}

/** 列表網址參數 → API 查詢參數 */
export function toAppointmentQuery(raw: Record<string, string | number>): AppointmentListQuery {
  const text = (key: string) => {
    const value = raw[key]
    return value === undefined ? '' : String(value).trim()
  }
  const query: AppointmentListQuery = {}
  const page = Number(raw.page)
  const pageSize = Number(raw.pageSize)
  if (Number.isInteger(page) && page >= 1) query.page = page
  if (Number.isInteger(pageSize) && pageSize >= 1) query.pageSize = pageSize
  if (ISO_DATE.test(text('from'))) query.from = text('from')
  if (ISO_DATE.test(text('to'))) query.to = text('to')
  const status = text('status')
  if (isStatus(status)) query.status = status
  if (text('serviceId')) query.serviceId = text('serviceId')
  if (text('q')) query.q = text('q').slice(0, 50)
  if (text('overdue') === 'true') query.overdue = true
  const sort = text('sort')
  if (isSort(sort)) query.sort = sort
  const order = text('order')
  if (order === 'asc' || order === 'desc') query.order = order
  return query
}

export async function fetchAppointments(raw: Record<string, string | number>, signal?: AbortSignal): Promise<ListPage<AppointmentListItem>> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/appointments', { params: { query: toAppointmentQuery(raw) }, signal }))
  return { items: body.data, meta: body.meta }
}

export async function fetchAppointment(id: string, signal?: AbortSignal): Promise<AppointmentDetail> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/appointments/{id}', { params: { path: { id } }, signal }))
  return body.data
}

export async function fetchAppointmentLogs(id: string, signal?: AbortSignal): Promise<AppointmentLog[]> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/appointments/{id}/logs', { params: { path: { id } }, signal }))
  return body.data
}

export interface StatusChangePayload {
  expectedVersion: number
  status: AppointmentTargetStatus
  reason?: string
}

export async function changeAppointmentStatus(id: string, payload: StatusChangePayload): Promise<AppointmentDetail> {
  const body = await unwrap(
    apiClient.PATCH('/api/v1/admin/appointments/{id}/status', {
      params: { path: { id } },
      body: { expectedVersion: payload.expectedVersion, status: payload.status, reason: payload.reason ?? null },
    }),
  )
  return body.data
}

export interface ReschedulePayload {
  expectedVersion: number
  serviceId: string
  /** 新的第一個時段 */
  slotId: string
  /** 從 slotId 起連續占用的時段數；畫面一律帶上（API 未提供時會維持目前的時段數） */
  slotCount: number
  reason: string
}

type RescheduleBody = operations['adminAppointmentsReschedule']['requestBody']['content']['application/json']

export async function rescheduleAppointment(id: string, payload: ReschedulePayload): Promise<AppointmentDetail> {
  // 一律送出 slotCount：API 未提供時維持目前的時段數，縮成一個時段也要明確指定
  const body: RescheduleBody = payload
  const result = await unwrap(apiClient.PATCH('/api/v1/admin/appointments/{id}/reschedule', { params: { path: { id } }, body }))
  return result.data
}

export interface ErasePayload {
  expectedVersion: number
}

/** 刪除個人資料（限管理員，無法復原） */
export async function eraseAppointment(id: string, body: ErasePayload): Promise<AppointmentDetail> {
  const result = await unwrap(apiClient.PATCH('/api/v1/admin/appointments/{id}/erase', { params: { path: { id } }, body }))
  return result.data
}

export interface NotesPayload {
  expectedVersion: number
  internalNote: string
}

export async function updateAppointmentNotes(id: string, payload: NotesPayload): Promise<AppointmentDetail> {
  const body = await unwrap(
    apiClient.PATCH('/api/v1/admin/appointments/{id}/notes', {
      params: { path: { id } },
      body: { expectedVersion: payload.expectedVersion, internalNote: payload.internalNote || null },
    }),
  )
  return body.data
}

/** 主管匯出：與列表相同的篩選與排序（不分頁） */
export function exportAppointmentsCsv(raw: Record<string, string | number>): Promise<DownloadedFile> {
  const params: Record<string, string> = {}
  for (const [key, value] of Object.entries(toAppointmentQuery(raw))) {
    if (value !== undefined && key !== 'page' && key !== 'pageSize') params[key] = String(value)
  }
  return fetchFile('/api/v1/admin/appointments/export.csv', params, 'appointments.csv')
}

export interface SlotListQuery {
  /** 台北曆日（含）；區間最長 93 天 */
  from: string
  to: string
  serviceId?: string
}

export async function fetchSlots(query: SlotListQuery, signal?: AbortSignal): Promise<AdminSlot[]> {
  const body = await unwrap(
    apiClient.GET('/api/v1/admin/slots', {
      params: { query: { from: query.from, to: query.to, ...(query.serviceId ? { serviceId: query.serviceId } : {}) } },
      signal,
    }),
  )
  return body.data
}

export async function fetchSlot(id: string, signal?: AbortSignal): Promise<AdminSlotDetail> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/slots/{id}', { params: { path: { id } }, signal }))
  return body.data
}

export async function createSlot(input: CreateSlotInput): Promise<AdminSlotDetail> {
  const body = await unwrap(apiClient.POST('/api/v1/admin/slots', { body: input }))
  return body.data
}

export type SlotUpdatePayload = UpdateSlotInput

export async function updateSlot(id: string, payload: SlotUpdatePayload): Promise<AdminSlotDetail> {
  const body = await unwrap(apiClient.PATCH('/api/v1/admin/slots/{id}', { params: { path: { id } }, body: payload }))
  return body.data
}

export interface SlotCopyPayload {
  sourceSlotIds: string[]
  targetDates: string[]
  /** true 只預覽衝突，不寫入 */
  dryRun: boolean
}

export async function copySlot(payload: SlotCopyPayload): Promise<SlotCopyResult> {
  const body = await unwrap(apiClient.POST('/api/v1/admin/slots/copy', { body: payload }))
  return body.data
}

/** 刪除時段（只有從沒有預約紀錄的時段可以刪；否則 409 SLOT_IN_USE） */
export async function deleteSlot(id: string, expectedVersion: number): Promise<void> {
  await unwrapEmpty(apiClient.DELETE('/api/v1/admin/slots/{id}', { params: { path: { id }, query: { expectedVersion } } }))
}

/** 一次刪除多個時段（復原「新增」用）；有預約紀錄或已不存在的會略過 */
export async function bulkDeleteSlots(slotIds: string[]): Promise<SlotBulkDeleteResult> {
  const body = await unwrap(apiClient.POST('/api/v1/admin/slots/bulk-delete', { body: { slotIds } }))
  return body.data
}

/** 快速排一天：同一天建立多個時段；dryRun 只檢查不寫入 */
export async function batchCreateSlots(input: BatchCreateSlotsInput): Promise<SlotBatchResult> {
  const body = await unwrap(apiClient.POST('/api/v1/admin/slots/batch', { body: input }))
  return body.data
}

export interface InternalScheduleListQuery {
  /** 台北曆日（含）；區間最長 93 天 */
  from: string
  to: string
}

export async function fetchInternalSchedules(query: InternalScheduleListQuery, signal?: AbortSignal): Promise<InternalSchedule[]> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/internal-schedules', { params: { query: { from: query.from, to: query.to } }, signal }))
  return body.data
}

export async function fetchInternalSchedule(id: string, signal?: AbortSignal): Promise<InternalSchedule> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/internal-schedules/{id}', { params: { path: { id } }, signal }))
  return body.data
}

export async function createInternalSchedule(input: CreateInternalScheduleInput): Promise<InternalSchedule> {
  const body = await unwrap(apiClient.POST('/api/v1/admin/internal-schedules', { body: input }))
  return body.data
}

export async function updateInternalSchedule(id: string, payload: UpdateInternalScheduleInput): Promise<InternalSchedule> {
  const body = await unwrap(apiClient.PATCH('/api/v1/admin/internal-schedules/{id}', { params: { path: { id } }, body: payload }))
  return body.data
}

export async function deleteInternalSchedule(id: string, expectedVersion: number): Promise<void> {
  await unwrapEmpty(apiClient.DELETE('/api/v1/admin/internal-schedules/{id}', { params: { path: { id }, query: { expectedVersion } } }))
}

export async function fetchBookingServices(signal?: AbortSignal): Promise<AdminBookingService[]> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/booking-services', { signal }))
  return body.data
}

export async function fetchBookingService(id: string, signal?: AbortSignal): Promise<AdminBookingService> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/booking-services/{id}', { params: { path: { id } }, signal }))
  return body.data
}

export interface BookingServiceUpdatePayload {
  expectedVersion: number
  bookingEnabled: boolean
  specialDateOnly: boolean
  /** 可連續預約多個時段；關閉只影響之後的新申請 */
  allowMultiSlot: boolean
}

export async function updateBookingService(id: string, payload: BookingServiceUpdatePayload): Promise<AdminBookingService> {
  const body = await unwrap(apiClient.PATCH('/api/v1/admin/booking-services/{id}', { params: { path: { id } }, body: payload }))
  return body.data
}

export async function fetchDashboard(signal?: AbortSignal): Promise<Dashboard> {
  const body = await unwrap(apiClient.GET('/api/v1/admin/dashboard', { signal }))
  return body.data
}
