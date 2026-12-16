import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Check, ChevronDown, ChevronUp, Eye, LoaderCircle, Pencil } from 'lucide-react'
import type { ContentEntryView } from '../model/entry'
import type { PayloadByApiKind } from '../model/payloads'
import { FIELD_LABELS } from '../model/fieldLabels'
import { issuesFromRaw } from '../model/issues'
import { IssueList, LoadError } from '../ui/IssueList'
import PayloadDiff from '../ui/PayloadDiff'
import StatusBadge, { type StatusTone } from '../../ui/StatusBadge'
import { formatAdminDateTime } from '../../ui/format'
import type { ContentListItem } from '../../../../hooks/admin/content/parse'
import type { Evaluation } from '../../../../hooks/admin/content/publishPlan'
import { editPath, previewPath, type ApiContentKind } from '../../../../pages/admin/content/kinds'
import { changeSummaryText, changedFieldNames } from './changeSummary'

const siteName = import.meta.env.VITE_PRIVATE_PREVIEW ? '私人預覽站' : '官網'

/** 這一次發布時，這一筆的進度 */
export type RunStatus = 'queued' | 'publishing' | 'published' | 'unchanged' | 'failed' | 'skipped'

const RUN_STATUS: Record<RunStatus, { label: string; tone: StatusTone }> = {
  queued: { label: '等待發布', tone: 'muted' },
  publishing: { label: '發布中…', tone: 'info' },
  published: { label: '已發布', tone: 'success' },
  unchanged: { label: '已是最新版本', tone: 'success' },
  failed: { label: '發布失敗', tone: 'danger' },
  skipped: { label: '這次沒有發布', tone: 'warning' },
}

interface DetailLike {
  data: ContentEntryView<PayloadByApiKind[ApiContentKind]> | undefined
  error: unknown
  refetch: () => unknown
}

interface Props {
  item: ContentListItem
  title: string
  detail: DetailLike
  /** 沒有發布權限時為 undefined：不顯示勾選與檢查 */
  evaluation: Evaluation | undefined
  selected: boolean
  onToggle: (checked: boolean) => void
  onRetryCheck: () => void
  /** 發布進行中：不能改勾選 */
  locked: boolean
  runStatus: RunStatus | null
}

/** 「發布變更」清單的一筆：勾選、改了什麼、檢查結果、預覽與修改連結、修改前後比對 */
export default function PendingChangeCard({ item, title, detail, evaluation, selected, onToggle, onRetryCheck, locked, runStatus }: Props) {
  const statusId = useId()
  const diffId = useId()
  const [expanded, setExpanded] = useState(false)
  const labels = FIELD_LABELS[item.apiKind]
  const entry = detail.data
  const isNew = !item.status.everPublished
  const changes = useMemo(() => (entry && !isNew ? changedFieldNames(entry.publishedPayload, entry.draft, labels) : null), [entry, isNew, labels])

  return (
    <li className="border border-line bg-white px-4 py-4 md:px-5">
      <div className="flex gap-3">
        {evaluation && (
          <input
            type="checkbox"
            checked={selected}
            disabled={locked || evaluation.state !== 'ready'}
            onChange={(event) => onToggle(event.target.checked)}
            aria-label={`發布「${title}」`}
            aria-describedby={statusId}
            className="mt-1.5 size-5 shrink-0 accent-vermilion disabled:cursor-not-allowed"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0">
              <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold tracking-[0.04em] break-words">
                {title}
                {runStatus && <StatusBadge tone={RUN_STATUS[runStatus].tone}>{RUN_STATUS[runStatus].label}</StatusBadge>}
              </h3>
              <p className="mt-1 text-ink-soft">
                {isNew ? (
                  <StatusBadge tone="info">新增（還沒上線過）</StatusBadge>
                ) : changes ? (
                  changeSummaryText(changes)
                ) : detail.error ? (
                  '無法載入修改內容'
                ) : (
                  <span className="text-ink-muted">正在比對修改…</span>
                )}
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                最後修改：{item.updatedByName ?? '系統'}，{formatAdminDateTime(item.updatedAt)}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <a href={previewPath(item.kind, item.id)} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
                <Eye size={16} aria-hidden="true" />
                預覽<span className="sr-only">「{title}」（另開分頁）</span>
              </a>
              <Link to={editPath(item.kind, item.id)} className="btn btn-outline btn-sm">
                <Pencil size={16} aria-hidden="true" />
                去修改<span className="sr-only">「{title}」</span>
              </Link>
            </div>
          </div>

          <div id={statusId} className="mt-3 empty:hidden">
            {evaluation && <CheckResult item={item} title={title} evaluation={evaluation} onRetry={onRetryCheck} />}
          </div>

          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            aria-controls={diffId}
            className="mt-2 inline-flex min-h-10 items-center gap-1 text-vermilion underline underline-offset-4"
          >
            {expanded ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
            {expanded ? '收起修改前後' : '查看修改前後'}
            <span className="sr-only">（{title}）</span>
          </button>
          <div id={diffId} hidden={!expanded} className="mt-3">
            {expanded &&
              (entry ? (
                <div className="bg-paper p-3 md:p-4">
                  <PayloadDiff
                    before={entry.publishedPayload}
                    after={entry.draft}
                    labels={labels}
                    beforeLabel={entry.publishedPayload ? `目前${siteName}上的版本` : '還沒上線過'}
                    afterLabel="這次要發布的內容"
                    emptyText={`這次要發布的內容與目前${siteName}上的版本相同。`}
                  />
                </div>
              ) : detail.error ? (
                <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
              ) : (
                <p className="text-ink-muted">正在載入內容…</p>
              ))}
          </div>
        </div>
      </div>
    </li>
  )
}

function CheckResult({ item, title, evaluation, onRetry }: { item: ContentListItem; title: string; evaluation: Evaluation; onRetry: () => void }) {
  switch (evaluation.state) {
    case 'checking':
      return (
        <p className="flex items-center gap-2 text-ink-muted">
          <LoaderCircle size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          正在檢查必要欄位、圖片與引用…
        </p>
      )
    case 'check-failed':
      return <LoadError error={evaluation.error} onRetry={onRetry} />
    case 'blocked':
      return (
        <div className="flex flex-col gap-2">
          <p className="font-medium text-vermilion">還不能發布，需要先處理：</p>
          {evaluation.issues.length > 0 && <IssueList issues={issuesFromRaw(evaluation.issues, FIELD_LABELS[item.apiKind])} />}
          {evaluation.dependencyProblems.length > 0 && (
            <ul className="flex flex-col gap-2">
              {evaluation.dependencyProblems.map((problem) => (
                <li key={problem} className="border-l-2 border-vermilion bg-[#fbf0ee] px-3 py-2 text-ink-soft">
                  {problem}
                </li>
              ))}
            </ul>
          )}
          {evaluation.issues.length > 0 && (
            <Link to={editPath(item.kind, item.id)} className="text-link w-fit">
              去補上<span className="sr-only">「{title}」需要處理的項目</span>
            </Link>
          )}
        </div>
      )
    case 'ready':
      return (
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-1.5 text-[#3d6b47]">
            <Check size={16} aria-hidden="true" />
            {evaluation.unchanged ? '檢查通過；內容與公開版本相同，發布不會產生新版本。' : '檢查通過，可以發布。'}
          </p>
          {evaluation.companions.length > 0 && (
            <p className="text-ink-soft">
              會和{evaluation.companions.map((companion) => `「${companion.title}」`).join('、')}一起發布（會先發布{evaluation.companions.length > 1 ? '它們' : '它'}）。
            </p>
          )}
        </div>
      )
  }
}
