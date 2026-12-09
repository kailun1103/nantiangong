import { RefreshCw } from 'lucide-react'
import { getErrorMessage } from '../../../../lib/api/errors'
import type { PublishIssue } from '../model/issues'

/** 發布前檢查或被擋下的項目清單 */
export function IssueList({ issues }: { issues: PublishIssue[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {issues.map((issue, index) => (
        <li key={`${issue.path}-${index}`} className="border-l-2 border-vermilion bg-[#fbf0ee] px-3 py-2">
          <span className="font-medium">{issue.label}</span>
          <span className="text-ink-soft">：{issue.message}</span>
        </li>
      ))}
    </ul>
  )
}

/** 對話框內載入檢查結果失敗時的提示與重試 */
export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-l-2 border-vermilion bg-[#fbf0ee] px-3 py-2">
      <span>無法取得檢查結果：{getErrorMessage(error)}</span>
      <button type="button" onClick={onRetry} className="btn btn-outline btn-sm">
        <RefreshCw size={16} aria-hidden="true" />
        重試
      </button>
    </div>
  )
}
