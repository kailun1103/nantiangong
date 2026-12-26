import { useState } from 'react'
import { useEraseAppointment, useRefreshAppointment } from '../../../hooks/admin/booking/useAppointments'
import type { AppointmentDetail } from '../../../hooks/admin/booking/types'
import ConfirmDialog from '../ui/ConfirmDialog'
import { useToast } from '../ui/useToast'
import { STALE_MESSAGE, bookingErrorMessage, isStaleError } from './bookingErrors'
import { isActiveStatus } from './labels'

/** 應民眾要求提前刪除個人資料（限管理員）；未刪除的預約滿三年由系統自動清除 */
export default function EraseDataPanel({ appointment }: { appointment: AppointmentDetail }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const mutation = useEraseAppointment(appointment.id)
  const refresh = useRefreshAppointment(appointment.id)

  function confirm() {
    mutation.mutate(
      { expectedVersion: appointment.version },
      {
        onSuccess: () => {
          setOpen(false)
          toast.success('已刪除個人資料', `預約 ${appointment.reference} 只保留服務、時間與狀態。`)
        },
        onError: (error) => {
          if (isStaleError(error)) {
            setOpen(false)
            void refresh()
            toast.error('資料已被更新', STALE_MESSAGE)
          }
        },
      },
    )
  }

  return (
    <>
      <p className="text-[0.9375rem] text-ink-soft">
        民眾要求刪除時使用，請先核對身分。未提前刪除的預約，滿三年會自動清除個人資料。
      </p>
      {isActiveStatus(appointment.status) ? (
        <p className="mt-2 text-[0.9375rem] text-ink-muted">請先取消、不受理或完成這筆預約，才能刪除。</p>
      ) : (
        <button
          type="button"
          onClick={() => {
            mutation.reset()
            setOpen(true)
          }}
          className="btn btn-outline btn-sm mt-3"
        >
          刪除個人資料
        </button>
      )}
      <ConfirmDialog
        open={open}
        title="刪除這筆預約的個人資料？"
        description={`將清除 ${appointment.participantName} 的姓名、電話、LINE ID、備註與操作原因，只保留服務、時間與狀態供統計。刪除後無法復原。先前匯出的 CSV 不會一併刪除，請自行處理。`}
        confirmLabel="刪除個人資料"
        cancelLabel="返回"
        tone="danger"
        pending={mutation.isPending}
        error={mutation.isError && !isStaleError(mutation.error) ? bookingErrorMessage(mutation.error) : undefined}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      />
    </>
  )
}
