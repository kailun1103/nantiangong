import StatusBadge from '../ui/StatusBadge'
import { PUBLIC_STATE_LABELS, draftLabelOf, publicStateOf, type EntryStatus } from './model/status'

interface Props {
  status: EntryStatus
  /** 只顯示公開狀態或未發布修改（列表欄位分開顯示時使用） */
  only?: 'public' | 'draft'
}

/** 內容的公開狀態與未發布修改；文字＋色點，不只靠顏色 */
export default function ContentStatusBadges({ status, only }: Props) {
  const publicState = PUBLIC_STATE_LABELS[publicStateOf(status)]
  const draft = draftLabelOf(status)

  if (only === 'public') return <StatusBadge tone={publicState.tone}>{publicState.label}</StatusBadge>
  if (only === 'draft') return draft ? <StatusBadge tone={draft.tone}>{draft.label}</StatusBadge> : <span className="text-ink-muted">—</span>

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <StatusBadge tone={publicState.tone}>{publicState.label}</StatusBadge>
      {draft && <StatusBadge tone={draft.tone}>{draft.label}</StatusBadge>}
    </span>
  )
}
