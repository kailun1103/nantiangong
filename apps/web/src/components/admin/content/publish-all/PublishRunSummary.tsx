import type { Ref } from 'react'
import { Link } from 'react-router'
import { CircleAlert, CircleCheck, X } from 'lucide-react'
import { getErrorMessage } from '../../../../lib/api/errors'
import type { RunOutcome } from '../../../../hooks/admin/content/publishPlan'
import { editPath, kindFromApi } from '../../../../pages/admin/content/kinds'
import { FIELD_LABELS } from '../model/fieldLabels'
import { IssueList } from '../ui/IssueList'
import { publishFailure } from './changeSummary'

const siteName = import.meta.env.VITE_PRIVATE_PREVIEW ? '私人預覽站' : '官網'

interface Props {
  outcomes: RunOutcome[]
  /** 整批中途停止的原因（例如網路中斷之外的意外錯誤）；沒有時為 null */
  error: unknown
  headingRef: Ref<HTMLHeadingElement>
  onDismiss: () => void
}

function quoted(titles: string[]): string {
  return titles.map((title) => `「${title}」`).join('、')
}

/** 一次發布的結果：成功幾項、失敗幾項與原因；失敗的項目留在清單上 */
export default function PublishRunSummary({ outcomes, error, headingRef, onDismiss }: Props) {
  const succeeded = outcomes.filter((outcome) => outcome.status === 'published' || outcome.status === 'unchanged')
  const failed = outcomes.filter((outcome) => outcome.status === 'failed' || outcome.status === 'skipped')
  const skipped = outcomes.filter((outcome) => outcome.status === 'skipped').length
  const problem = failed.length > 0 || error !== null

  return (
    <section
      aria-labelledby="publish-run-summary"
      className={`mb-6 border px-4 py-4 md:px-5 ${problem ? 'border-[#e6d2a6] bg-[#fbf3e2]' : 'border-[#c4d6c7] bg-[#eef4ee]'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="publish-run-summary" ref={headingRef} tabIndex={-1} className="flex items-center gap-2 text-lg font-semibold tracking-[0.04em] outline-none">
          {problem ? <CircleAlert size={20} aria-hidden="true" className="text-[#7a4f0f]" /> : <CircleCheck size={20} aria-hidden="true" className="text-[#3d6b47]" />}
          發布結果：成功 {succeeded.length} 項・失敗 {failed.length} 項
        </h2>
        <button type="button" onClick={onDismiss} className="-mt-1 -mr-2 inline-flex size-10 shrink-0 items-center justify-center text-ink-soft hover:text-ink">
          <X size={20} aria-hidden="true" />
          <span className="sr-only">關閉發布結果</span>
        </button>
      </div>

      {succeeded.length > 0 && (
        <p className="mt-2 text-ink-soft">
          已發布到{siteName}：{quoted(succeeded.map((outcome) => outcome.item.title))}。
        </p>
      )}
      {!problem && <p className="mt-1 text-ink-soft">勾選的項目都已發布完成。</p>}
      {skipped > 0 && <p className="mt-1 text-ink-soft">其中 {skipped} 項因為要一起發布的項目沒有成功，這次先不發布。</p>}
      {error !== null && (
        <p role="alert" className="mt-2 border-l-2 border-vermilion bg-[#fbf0ee] px-3 py-2 text-ink-soft">
          發布中途停止：{getErrorMessage(error)}。已完成的項目不受影響，請重新整理後再試一次。
        </p>
      )}

      {failed.length > 0 && (
        <ul className="mt-3 flex flex-col gap-3">
          {failed.map((outcome) => (
            <li key={outcome.item.key} className="border border-line bg-white px-3 py-3">
              <p className="font-medium">
                <Link to={editPath(kindFromApi(outcome.item.apiKind), outcome.item.id)} className="text-link min-h-0">
                  {outcome.item.title}
                </Link>
              </p>
              <FailureReason outcome={outcome} />
            </li>
          ))}
        </ul>
      )}
      {failed.length > 0 && <p className="mt-3 text-[0.9375rem] text-ink-soft">沒有發布的項目仍留在下方清單，處理好之後可以再發布一次。</p>}
    </section>
  )
}

function FailureReason({ outcome }: { outcome: RunOutcome }) {
  if (outcome.status === 'skipped') {
    return (
      <p className="mt-1 text-ink-soft">
        要一起發布的{quoted(outcome.because.map((companion) => companion.title))}沒有發布成功，這一項先不發布，避免{siteName}上引用到還沒上線的內容。
      </p>
    )
  }
  if (outcome.status !== 'failed') return null
  const failure = publishFailure(outcome.error, FIELD_LABELS[outcome.item.apiKind])
  return (
    <div className="mt-1 flex flex-col gap-2">
      <p className="text-ink-soft">{failure.message}</p>
      {failure.issues && <IssueList issues={failure.issues} />}
    </div>
  )
}
