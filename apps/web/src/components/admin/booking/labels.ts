import { formatAdminDateTime, formatAdminTime, formatCalendarDay } from '../ui/format'
import type { StatusTone } from '../ui/StatusBadge'
import type {
  AppointmentLogAction,
  AppointmentSlotRef,
  AppointmentStatus,
  AppointmentTargetStatus,
  BookingServicePublicStatus,
} from '../../../hooks/admin/booking/types'

/* 預約後台的中文標籤與狀態規則（implementation-plan §7.2 狀態機） */

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  PENDING: '待確認',
  CONFIRMED: '已確認',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REJECTED: '不受理',
}

export const APPOINTMENT_STATUS_TONES: Record<AppointmentStatus, StatusTone> = {
  PENDING: 'warning',
  CONFIRMED: 'success',
  COMPLETED: 'info',
  CANCELLED: 'muted',
  REJECTED: 'danger',
}

export const APPOINTMENT_STATUSES: AppointmentStatus[] = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'REJECTED']

/** 占用名額的狀態 */
export const ACTIVE_STATUSES: readonly AppointmentStatus[] = ['PENDING', 'CONFIRMED']

export function isActiveStatus(status: AppointmentStatus): boolean {
  return ACTIVE_STATUSES.includes(status)
}

export const LOG_ACTION_LABELS: Record<AppointmentLogAction, string> = {
  CREATED: '民眾送出申請',
  STATUS_CHANGED: '變更狀態',
  RESCHEDULED: '改期',
  NOTE_UPDATED: '更新內部備註',
}

export const PUBLIC_STATUS_LABELS: Record<BookingServicePublicStatus, string> = {
  PUBLISHED: '已發布',
  UNPUBLISHED: '未發布',
  ARCHIVED: '已封存',
}

export const PUBLIC_STATUS_TONES: Record<BookingServicePublicStatus, StatusTone> = {
  PUBLISHED: 'success',
  UNPUBLISHED: 'neutral',
  ARCHIVED: 'muted',
}

export type AppointmentAction = AppointmentTargetStatus | 'RESCHEDULE'

/** 原因與內部備註的字數上限 */
export const REASON_MAX = 500
export const INTERNAL_NOTE_MAX = 1000

/** 台北日期時間＋結束時分：2026/12/08（二）14:00–15:00 */
export function formatSlotTime(startsAt: string, endsAt: string): string {
  return `${formatAdminDateTime(startsAt)}–${formatAdminTime(endsAt)}`
}

/** 以台北曆日與時分表示的時段：2026/12/08（二）14:00–15:00 */
export function formatSlotRef(slot: Pick<AppointmentSlotRef, 'date' | 'startTime' | 'endTime'>): string {
  return `${formatCalendarDay(slot.date)}${slot.startTime}–${slot.endTime}`
}
