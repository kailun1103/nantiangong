import type { AppointmentLog } from '../../../hooks/admin/booking/types'
import { formatAdminDateTime } from '../ui/format'
import { APPOINTMENT_STATUS_LABELS, LOG_ACTION_LABELS, formatAppointmentTime, logTimeChange } from './labels'

/** 操作時間軸：誰、何時、做了什麼、原因與前後差異（不重複顯示姓名電話） */
export default function AppointmentTimeline({ logs }: { logs: AppointmentLog[] }) {
  if (logs.length === 0) return <p className="text-ink-muted">尚無操作紀錄。</p>

  return (
    <ol className="relative border-l border-line pl-6">
      {logs.map((log) => {
        // 時間為第一個時段的開始 ～ 最後一個時段的結束（可能連續占多個時段）
        const time = logTimeChange(log)
        return (
          <li key={log.id} className="relative pb-6 last:pb-0">
            <span aria-hidden="true" className="absolute top-2 -left-[1.6rem] size-2.5 rounded-full border-2 border-paper bg-vermilion" />
            <p className="font-medium">
              {LOG_ACTION_LABELS[log.action]}
              {log.action === 'STATUS_CHANGED' && log.toStatus && `：${APPOINTMENT_STATUS_LABELS[log.toStatus]}`}
            </p>
            <p className="text-[0.9375rem] text-ink-muted">
              <time dateTime={log.createdAt}>{formatAdminDateTime(log.createdAt)}</time>
              {' · '}
              {log.actor ? log.actor.displayName : log.action === 'CREATED' ? '民眾（官網）' : '系統'}
            </p>
            <dl className="mt-1.5 grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1 text-[0.9375rem]">
              {log.fromStatus && log.toStatus && log.fromStatus !== log.toStatus && (
                <>
                  <dt className="text-ink-muted">狀態</dt>
                  <dd>
                    {APPOINTMENT_STATUS_LABELS[log.fromStatus]} → {APPOINTMENT_STATUS_LABELS[log.toStatus]}
                  </dd>
                </>
              )}
              {time && (
                <>
                  <dt className="text-ink-muted">時段</dt>
                  <dd className="tabular-nums">
                    {time.from ? `${formatAppointmentTime(time.from)} → ${formatAppointmentTime(time.to)}` : formatAppointmentTime(time.to)}
                  </dd>
                </>
              )}
              {log.fromService && log.toService && log.fromService.id !== log.toService.id && (
                <>
                  <dt className="text-ink-muted">服務</dt>
                  <dd>
                    {log.fromService.name} → {log.toService.name}
                  </dd>
                </>
              )}
              {log.reason && (
                <>
                  <dt className="text-ink-muted">原因</dt>
                  <dd className="break-words whitespace-pre-wrap">{log.reason}</dd>
                </>
              )}
            </dl>
          </li>
        )
      })}
    </ol>
  )
}
