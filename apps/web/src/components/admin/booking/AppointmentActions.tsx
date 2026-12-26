import { useRef, useState } from 'react'
import { useChangeAppointmentStatus, useRefreshAppointment } from '../../../hooks/admin/booking/useAppointments'
import type { AppointmentDetail, AppointmentTargetStatus } from '../../../hooks/admin/booking/types'
import ConfirmDialog from '../ui/ConfirmDialog'
import { useToast } from '../ui/useToast'
import { RESCHEDULE_TRIGGER_ID } from './rescheduleTrigger'
import { STALE_MESSAGE, bookingErrorMessage, isStaleError } from './bookingErrors'
import { APPOINTMENT_STATUS_LABELS, REASON_MAX, formatAppointmentTime, type AppointmentAction } from './labels'

interface Props {
  appointment: AppointmentDetail
  /** 開啟改期面板 */
  onReschedule: () => void
  rescheduleOpen: boolean
}

interface ActionCopy {
  button: string
  /** 成功通知標題 */
  done: string
  title: string
  description: (a: AppointmentDetail) => string
  tone: 'default' | 'danger'
  reason: boolean
  buttonClass: string
}

const COPY: Record<AppointmentTargetStatus, ActionCopy> = {
  CONFIRMED: {
    button: '確認預約',
    done: '已確認預約',
    title: '確認這筆預約？',
    description: (a) => `已與 ${a.participantName} 聯繫並確認 ${formatAppointmentTime(a)} 的「${a.service.name}」。確認後狀態改為「已確認」，名額維持占用。`,
    tone: 'default',
    reason: false,
    buttonClass: 'btn-primary',
  },
  REJECTED: {
    button: '不受理',
    done: '已不受理',
    title: '不受理這筆申請？',
    description: () => '不受理後名額會釋出給其他人，這筆申請不能再改回有效狀態；如需再服務，請建立新預約。原因會寫入操作紀錄。',
    tone: 'danger',
    reason: true,
    buttonClass: 'btn-outline',
  },
  CANCELLED: {
    button: '取消預約',
    done: '已取消預約',
    title: '取消這筆預約？',
    description: () => '取消後名額會釋出給其他人，這筆預約不能再改回有效狀態；如需再服務，請建立新預約。原因會寫入操作紀錄。',
    tone: 'danger',
    reason: true,
    buttonClass: 'btn-outline',
  },
  COMPLETED: {
    button: '標示完成',
    done: '已標示完成',
    title: '標示為已完成？',
    description: () => '服務已經進行完畢。完成是最終狀態，之後不能再變更。',
    tone: 'default',
    reason: false,
    buttonClass: 'btn-outline',
  },
}

/** 依目前狀態提供確認、不受理、取消、完成與改期；不允許的操作不顯示 */
export default function AppointmentActions({ appointment, onReschedule, rescheduleOpen }: Props) {
  const toast = useToast()
  const [pending, setPending] = useState<AppointmentTargetStatus | null>(null)
  // 操作成功後原按鈕可能消失（例如確認後不再有「確認預約」），焦點移到這個區塊，讀屏可接著讀到新狀態
  const regionRef = useRef<HTMLDivElement>(null)
  const mutation = useChangeAppointmentStatus(appointment.id)
  const refresh = useRefreshAppointment(appointment.id)
  // 可用操作以 API 判斷為準（完成只在已確認且時段已開始時出現）
  const order: AppointmentAction[] = ['CONFIRMED', 'COMPLETED', 'RESCHEDULE', 'REJECTED', 'CANCELLED']
  const actions = order.filter((action) =>
    action === 'RESCHEDULE' ? appointment.canReschedule : appointment.allowedStatuses.includes(action),
  )

  const copy = pending ? COPY[pending] : null

  function confirm(reason: string) {
    if (!pending) return
    const target = pending
    mutation.mutate(
      { expectedVersion: appointment.version, status: target, ...(reason ? { reason } : {}) },
      {
        onSuccess: () => {
          setPending(null)
          toast.success(COPY[target].done, `預約 ${appointment.reference} 目前為「${APPOINTMENT_STATUS_LABELS[target]}」。`)
        },
        onError: (error) => {
          if (isStaleError(error)) {
            setPending(null)
            void refresh()
            toast.error('資料已被更新', STALE_MESSAGE)
          }
        },
      },
    )
  }

  const startedNotice = appointment.status === 'CONFIRMED' && !actions.includes('COMPLETED')

  return (
    <div ref={regionRef} tabIndex={-1} className="flex flex-col gap-3 outline-none">
      {appointment.erasedAt ? (
        <p className="text-ink-soft">個人資料已刪除，這筆預約只留作統計，不能再變更。</p>
      ) : actions.length === 0 ? (
        <p className="text-ink-soft">
          這筆預約已是「{APPOINTMENT_STATUS_LABELS[appointment.status]}」，不能再變更狀態。如需再次服務，請建立新的預約申請。
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) =>
            action === 'RESCHEDULE' ? (
              <button key={action} id={RESCHEDULE_TRIGGER_ID} type="button" onClick={onReschedule} aria-expanded={rescheduleOpen} className="btn btn-outline btn-sm">
                改期
              </button>
            ) : (
              <button
                key={action}
                type="button"
                onClick={() => {
                  mutation.reset()
                  setPending(action)
                }}
                className={`btn btn-sm ${COPY[action].buttonClass}`}
              >
                {COPY[action].button}
              </button>
            ),
          )}
        </div>
      )}
      {startedNotice && <p className="text-[0.9375rem] text-ink-muted">時段開始後才能標示完成。</p>}

      <ConfirmDialog
        open={copy !== null}
        title={copy?.title ?? ''}
        description={copy ? copy.description(appointment) : ''}
        confirmLabel={copy?.button ?? '確認'}
        cancelLabel="返回"
        tone={copy?.tone}
        reason={copy?.reason ? { label: '原因', required: true, maxLength: REASON_MAX, description: '會寫入操作紀錄，供其他管理員查看。' } : undefined}
        pending={mutation.isPending}
        error={mutation.isError && !isStaleError(mutation.error) ? bookingErrorMessage(mutation.error) : undefined}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
        fallbackFocusRef={regionRef}
      />
    </div>
  )
}
