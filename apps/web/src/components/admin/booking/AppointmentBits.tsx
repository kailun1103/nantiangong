import { AlertTriangle, Phone } from 'lucide-react'
import { formatPhone, phoneHref } from '../../../lib/phone'
import { formatCalendarDay, formatWaitingTime } from '../ui/format'
import StatusBadge from '../ui/StatusBadge'
import type { AppointmentSlotRef, AppointmentStatus } from '../../../hooks/admin/booking/types'
import { APPOINTMENT_STATUS_LABELS, APPOINTMENT_STATUS_TONES, appointmentTimeParts, formatSlotRef, type AppointmentTimeSource } from './labels'

/* 預約後台共用的小元件：狀態、電話、等待提示、時段時間 */

export function AppointmentStatusBadge({ status }: { status: AppointmentStatus }) {
  return <StatusBadge tone={APPOINTMENT_STATUS_TONES[status]}>{APPOINTMENT_STATUS_LABELS[status]}</StatusBadge>
}

/** 可點擊撥打的電話；格式不正確時顯示原文字 */
export function PhoneLink({ phone, className = '' }: { phone: string; className?: string }) {
  // 個資已刪除的預約沒有電話
  if (!phone) return null
  const href = phoneHref(phone)
  if (!href) return <span className={className}>{phone}</span>
  return (
    <a href={href} className={`inline-flex min-h-9 items-center gap-1.5 text-ink underline decoration-gold underline-offset-4 hover:text-vermilion ${className}`}>
      <Phone size={15} aria-hidden="true" className="shrink-0" />
      <span className="tabular-nums">{formatPhone(phone)}</span>
      <span className="sr-only">（撥打）</span>
    </a>
  )
}

/**
 * 待確認的等待時間（以申請時間計算）；超過 24 小時以警示呈現，只提醒、不會自動取消。
 * overdue 由 API 判斷（與列表 overdue 篩選、總覽筆數一致）。
 */
export function WaitingHint({ status, createdAt, overdue }: { status: AppointmentStatus; createdAt: string; overdue: boolean }) {
  if (status !== 'PENDING') return <span className="text-ink-muted">—</span>
  const waiting = formatWaitingTime(createdAt)
  if (!overdue) return <span className="text-ink-soft">已等待 {waiting}</span>
  return (
    <span className="inline-flex items-center gap-1 font-medium text-[#7a4f0f]">
      <AlertTriangle size={15} aria-hidden="true" className="shrink-0" />
      已等待 {waiting}
      <span className="sr-only">，超過 24 小時未處理</span>
    </span>
  )
}

/** 台北日期時間＋結束時分：2026/12/08（二）14:00–15:00 */
export function SlotTime({ slot }: { slot: Pick<AppointmentSlotRef, 'date' | 'startTime' | 'endTime'> }) {
  return <span className="tabular-nums">{formatSlotRef(slot)}</span>
}

/**
 * 預約整段時間：2026/12/11（五）10:00–13:00（3 小時）。
 * 只占一個時段時與 SlotTime 相同；占多個時段時加上總長度（文字與 formatAppointmentTime 一致）。
 */
export function AppointmentTime({ appointment, withDate = true }: { appointment: AppointmentTimeSource; withDate?: boolean }) {
  const { date, startTime, endTime, duration } = appointmentTimeParts(appointment)
  return (
    <span className="tabular-nums">
      {withDate && formatCalendarDay(date)}
      {startTime}–{endTime}
      {duration && <span className="text-ink-soft">（{duration}）</span>}
    </span>
  )
}
