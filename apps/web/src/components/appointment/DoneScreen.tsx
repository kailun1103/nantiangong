import { CheckCircle2 } from 'lucide-react'
import { PENDING_CONFIRMATION_NOTE } from '../../data/appointment'
import { formatDate } from '../../lib/date'
import type { AppointmentReceipt } from './api'
import ContactFallback from './ContactFallback'
import { formatTimeSpan } from './form'

interface Props {
  receipt: AppointmentReceipt
  onRestart: () => void
}

/** 送出成功：申請編號、申請摘要與「待宮方確認」；不再顯示申請人的個人資料 */
export default function DoneScreen({ receipt, onRestart }: Props) {
  return (
    <div className="step-enter border-t-2 border-ink pt-8">
      <p className="flex items-center gap-2 text-vermilion">
        <CheckCircle2 size={22} aria-hidden="true" />
        <span className="font-medium">申請已送出</span>
      </p>
      <h2 tabIndex={-1} className="mt-3 font-serif text-[clamp(1.75rem,4vw,2.25rem)] tracking-[0.1em] outline-none">
        待宮方確認
      </h2>
      <p className="mt-4 max-w-[34em] text-lg leading-relaxed">{PENDING_CONFIRMATION_NOTE}</p>

      <dl className="mt-8 grid grid-cols-[6rem_1fr] gap-x-4 gap-y-3 border-y border-line py-6">
        <dt className="text-ink-muted">申請編號</dt>
        <dd className="font-serif text-xl tracking-[0.08em] break-all tabular-nums">{receipt.reference}</dd>
        <dt className="text-ink-muted">服務</dt>
        <dd className="min-w-0 break-words">{receipt.serviceName}</dd>
        <dt className="text-ink-muted">日期</dt>
        <dd>{formatDate(receipt.date)}</dd>
        <dt className="text-ink-muted">時段</dt>
        <dd className="tabular-nums">{formatTimeSpan(receipt, receipt.slotCount)}</dd>
        <dt className="text-ink-muted">狀態</dt>
        <dd>待宮方確認</dd>
      </dl>
      <p className="mt-4 text-[0.9375rem] text-ink-muted">
        請記下申請編號，聯繫本宮時提供即可查詢。編號僅供識別，無法用來線上查閱或修改申請。
      </p>

      <ContactFallback className="mt-8" title="需要改期、取消或有疑問？">
        <p>請透過 LINE 或電話聯繫本宮，由宮方協助處理。</p>
      </ContactFallback>

      <button type="button" onClick={onRestart} className="text-link mt-8">
        再申請一筆預約
      </button>
    </div>
  )
}
