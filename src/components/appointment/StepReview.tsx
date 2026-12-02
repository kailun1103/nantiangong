import type { ReactNode } from 'react'
import { getServiceBySlug } from '../../data/services'
import { formatDate } from '../../lib/date'
import type { AppointmentData } from './form'

interface Props {
  data: AppointmentData
  onEdit: (step: number) => void
}

function Group({ title, step, onEdit, children }: { title: string; step: number; onEdit: (s: number) => void; children: ReactNode }) {
  return (
    <div className="border-b border-line py-6">
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-sans text-lg font-medium tracking-[0.06em]">{title}</h3>
        <button
          type="button"
          onClick={() => onEdit(step)}
          className="min-h-11 px-1 text-ink-soft underline decoration-gold underline-offset-4 hover:text-vermilion"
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

export default function StepReview({ data, onEdit }: Props) {
  const service = getServiceBySlug(data.service)

  return (
    <div>
      <h2 className="font-serif text-[1.625rem] tracking-[0.1em]">確認資料</h2>
      <p className="mt-2 text-ink-soft">請確認以下內容。按下「完成流程展示」後，資料不會送出，也不會成立預約。</p>
      <div className="mt-4 border-t border-line">
        <Group title="服務項目" step={0} onEdit={onEdit}>
          <Row label="服務" value={service?.name} />
        </Group>
        <Group title="日期時段" step={1} onEdit={onEdit}>
          <Row label="日期" value={data.date ? formatDate(data.date) : undefined} />
          <Row label="時段" value={data.time} />
        </Group>
        <Group title="聯絡資料" step={2} onEdit={onEdit}>
          <Row label="姓名" value={data.name.trim()} />
          <Row label="電話" value={data.phone.trim()} />
          <Row label="LINE ID" value={data.lineId.trim()} />
          <Row label="備註" value={data.note.trim()} />
        </Group>
      </div>
    </div>
  )
}
