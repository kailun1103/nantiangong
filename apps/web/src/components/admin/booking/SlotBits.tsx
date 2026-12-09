import type { AdminSlot } from '../../../hooks/admin/booking/types'
import StatusBadge from '../ui/StatusBadge'

/** 名額使用：已預約／名額，額滿時標示 */
export function SlotUsage({ slot }: { slot: Pick<AdminSlot, 'activeCount' | 'capacity'> }) {
  const full = slot.activeCount >= slot.capacity
  return (
    <span className="tabular-nums">
      {slot.activeCount}／{slot.capacity}
      {full && <span className="ml-1.5 text-sm text-vermilion">額滿</span>}
    </span>
  )
}

export function SlotOpenBadge({ isOpen }: { isOpen: boolean }) {
  return isOpen ? <StatusBadge tone="success">開放</StatusBadge> : <StatusBadge tone="muted">關閉</StatusBadge>
}

export function SlotServices({ slot }: { slot: Pick<AdminSlot, 'services'> }) {
  if (slot.services.length === 0) return <span className="text-vermilion">未設定服務</span>
  return <span>{slot.services.map((s) => s.name).join('、')}</span>
}
