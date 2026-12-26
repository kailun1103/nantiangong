import type { ReactNode } from 'react'
import { formatDate } from '../../lib/date'
import { formatPhone } from '../../lib/phone'
import type { BookableService, SlotOption } from './api'
import NewWindowHint from '../ui/NewWindowHint'
import { formatTimeSpan, spanOf, type AppointmentDraft } from './form'

interface Props {
  data: AppointmentDraft
  service: BookableService | undefined
  /** 所選的時段（連續多個時段時為整段，依開始時間排列）；查不到時為 undefined */
  slots: SlotOption[] | undefined
  /** 送出中不可改回前面的步驟 */
  locked: boolean
  onEdit: (step: number) => void
}

function Group({
  title,
  step,
  locked,
  onEdit,
  children,
}: {
  title: string
  step: number
  locked: boolean
  onEdit: (s: number) => void
  children: ReactNode
}) {
  return (
    <div className="border-b border-line py-6">
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-sans text-lg font-medium tracking-[0.06em]">{title}</h3>
        <button
          type="button"
          onClick={() => onEdit(step)}
          disabled={locked}
          className="min-h-11 px-1 text-ink-soft underline decoration-gold underline-offset-4 hover:text-vermilion disabled:cursor-not-allowed disabled:opacity-50"
        >
          修改<span className="sr-only">{title}</span>
        </button>
      </div>
      <dl className="mt-3 grid grid-cols-[5.5rem_1fr] gap-x-4 gap-y-2">{children}</dl>
    </div>
  )
}

function Row({ label, value }: { label: string; value?: string }) {
  return (
    <>
      <dt className="text-ink-muted">{label}</dt>
      <dd className="min-w-0 break-words whitespace-pre-line">{value || <span className="text-ink-muted">未填寫</span>}</dd>
    </>
  )
}

export default function StepReview({ data, service, slots, locked, onEdit }: Props) {
  const span = slots ? spanOf(slots) : undefined
  return (
    <div>
      <h2 tabIndex={-1} className="font-serif text-[1.625rem] tracking-[0.1em] outline-none">
        確認資料
      </h2>
      <p className="mt-2 text-ink-soft">
        請確認以下內容。送出後為「待宮方確認」，宮方以電話或 LINE 與您確認後預約才成立；如需改期或取消，請聯繫本宮。
      </p>
      <div className="mt-4 border-t border-line">
        <Group title="服務項目" step={0} locked={locked} onEdit={onEdit}>
          <Row label="服務" value={service?.name} />
        </Group>
        <Group title="日期時段" step={1} locked={locked} onEdit={onEdit}>
          <Row label="日期" value={data.date ? formatDate(data.date) : undefined} />
          <Row label="時段" value={span && slots ? formatTimeSpan(span, slots.length) : undefined} />
        </Group>
        <Group title="聯絡資料" step={2} locked={locked} onEdit={onEdit}>
          <Row label="姓名" value={data.name.trim()} />
          <Row label="電話" value={data.phone.trim() ? formatPhone(data.phone) : undefined} />
          <Row label="LINE ID" value={data.lineId.trim()} />
          <Row label="備註" value={data.note.trim()} />
        </Group>
      </div>
      <p className="mt-6 text-ink-soft">
        送出前請閱讀
        {/* 另開視窗，避免離開後已填的資料消失 */}
        <a href="/privacy" target="_blank" className="underline decoration-gold underline-offset-4 hover:text-vermilion">
          《隱私權告知》
          <NewWindowHint />
        </a>
        ，了解本宮如何使用您的資料。
      </p>
    </div>
  )
}
