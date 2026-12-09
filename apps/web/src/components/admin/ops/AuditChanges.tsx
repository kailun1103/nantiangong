import { ArrowRight } from 'lucide-react'
import type { AuditLog } from '../../../hooks/admin/ops/api'
import { describeChanges, type AuditNameLookup } from './auditFormat'

interface Props {
  changes: AuditLog['changes']
  /** 服務 id／代碼對應的名稱；未提供時顯示原值 */
  names?: AuditNameLookup
}

/** 變更內容：逐欄顯示「欄位：前 → 後」；沒有差異時顯示破折號 */
export default function AuditChanges({ changes, names }: Props) {
  const lines = describeChanges(changes, names)
  if (lines.length === 0) return <span className="text-ink-muted">—</span>
  return (
    <dl className="grid gap-1 text-[0.9375rem]">
      {lines.map((line) => (
        <div key={line.key} className="min-w-0">
          <dt className="inline text-ink-muted">{line.label}：</dt>
          <dd className="inline wrap-anywhere">
            {line.value !== undefined ? (
              line.value
            ) : (
              <>
                <span className="text-ink-soft">{line.from}</span>
                <ArrowRight size={14} aria-hidden="true" className="mx-1 inline align-[-2px] text-ink-muted" />
                <span className="sr-only">改為</span>
                <span>{line.to}</span>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}
