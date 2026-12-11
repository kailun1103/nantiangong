import { formatDuration, formatMinutes, minutesBetween } from '../../../lib/duration'
import { formatAdminDateTime, formatAdminTime, formatCalendarDay } from '../ui/format'
import type { StatusTone } from '../ui/StatusBadge'
import type {
  AppointmentLog,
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

/*
 * 一筆預約可以占一個或多個連續時段：時間為「第一個時段的開始 ～ 最後一個時段的結束」。
 * 畫面上所有預約時間都用下面的格式，占多個時段時在後面加上總長度，例如
 * 「2026/12/11（五）10:00–13:00（3 小時）」；只占一個時段時與原本相同，不加長度。
 * 長度以實際起訖時間計算（時段不一定剛好一小時），不以時段數推算。
 */

type SlotRefTime = Pick<AppointmentSlotRef, 'id' | 'date' | 'startTime' | 'endTime' | 'startsAt' | 'endsAt'>

export interface AppointmentTimeSource {
  /** 第一個時段 */
  slot: SlotRefTime
  /** 最後一個時段；只占一個時段或資料沒有時（null）以第一個時段代替 */
  endSlot?: SlotRefTime | null
  /** 占用的時段數；沒有提供時（例如操作紀錄）以第一個與最後一個時段是否不同來判斷 */
  slotCount?: number
}

export interface AppointmentTimeParts {
  date: string
  startTime: string
  endTime: string
  /** 占多個時段時的總長度（例如「3 小時」）；只占一個時段時為 null */
  duration: string | null
}

export function appointmentTimeParts({ slot, endSlot, slotCount }: AppointmentTimeSource): AppointmentTimeParts {
  const last = endSlot ?? slot
  const multiple = slotCount === undefined ? last.id !== slot.id : slotCount > 1
  const minutes = minutesBetween(slot.startsAt, last.endsAt)
  return {
    date: slot.date,
    startTime: slot.startTime,
    endTime: last.endTime,
    duration: multiple && minutes > 0 ? formatDuration(slot.startsAt, last.endsAt) : null,
  }
}

/**
 * 預約時間：2026/12/11（五）10:00–13:00（3 小時）。
 * withDate: false 只顯示時分（例如「今天的預約」清單）：10:00–13:00（3 小時）
 */
export function formatAppointmentTime(source: AppointmentTimeSource, options: { withDate?: boolean } = {}): string {
  const { date, startTime, endTime, duration } = appointmentTimeParts(source)
  const day = options.withDate === false ? '' : formatCalendarDay(date)
  return `${day}${startTime}–${endTime}${duration ? `（${duration}）` : ''}`
}

const CLOCK = /^(\d{2}):(\d{2})$/

function clockToMinutes(value: string): number | null {
  const match = CLOCK.exec(value)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/**
 * 只有台北時分的整段時間（時段詳細頁的占用預約）：10:00–13:00（3 小時）。
 * 占多個時段時才加長度；結束早於開始時視為跨過午夜。
 */
export function formatClockRange(startTime: string, endTime: string, slotCount: number): string {
  const start = clockToMinutes(startTime)
  const end = clockToMinutes(endTime)
  let duration: string | null = null
  if (slotCount > 1 && start !== null && end !== null && end !== start) {
    duration = formatMinutes(end > start ? end - start : end + 24 * 60 - start)
  }
  return `${startTime}–${endTime}${duration ? `（${duration}）` : ''}`
}

type LogTimeFields = Pick<AppointmentLog, 'action' | 'fromSlot' | 'fromEndSlot' | 'toSlot' | 'toEndSlot'>

function sameTime(a: AppointmentTimeSource, b: AppointmentTimeSource): boolean {
  return a.slot.id === b.slot.id && (a.endSlot ?? a.slot).id === (b.endSlot ?? b.slot).id
}

/**
 * 操作紀錄要顯示的時間：民眾申請（CREATED）顯示申請的時間（from 為 null）；
 * 改期且時間有變（第一個或最後一個時段不同）時顯示改期前後。其他情況為 null。
 */
export function logTimeChange(log: LogTimeFields): { from: AppointmentTimeSource | null; to: AppointmentTimeSource } | null {
  const from = log.fromSlot ? { slot: log.fromSlot, endSlot: log.fromEndSlot } : null
  const to = log.toSlot ? { slot: log.toSlot, endSlot: log.toEndSlot } : null
  if (!to) return null
  if (log.action === 'CREATED' && !from) return { from: null, to }
  return from && !sameTime(from, to) ? { from, to } : null
}
