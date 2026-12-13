import { useId, useState, type RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import LoadingState from '../ui/LoadingState'
import ModalDialog from './ui/ModalDialog'
import { IssueList, LoadError } from './ui/IssueList'
import { issuesFromError, workflowErrorMessage, type PublishIssue } from './model/issues'
import type { FieldLabels } from './model/diff'
import type { PublishCheck } from './WorkflowActions'

interface Props {
  open: boolean
  /** 對話框標題中的項目名稱（待審清單使用）；未給時為「發布到官網」 */
  itemTitle?: string
  draftVersion: number
  everPublished: boolean
  fieldLabels: FieldLabels
  /** 開啟時向後端取得發布前檢查 */
  loadPublishCheck: () => Promise<PublishCheck>
  onPublish: () => Promise<void>
  onClose: () => void
  /** 關閉後觸發按鈕已移除（例如待審清單發布後該筆消失）時的焦點去處 */
  fallbackFocusRef?: RefObject<HTMLElement | null>
}

/**
 * 主管發布對話框：先顯示後端的發布前檢查（必要欄位、圖片、引用與連結），
 * 有問題時列出項目並停用「發布」；草稿與公開版本相同時說明不會產生新版本。
 */
export default function PublishDialog({ open, itemTitle, onClose, fallbackFocusRef, ...props }: Props) {
  const [pending, setPending] = useState(false)
  return (
    <ModalDialog
      open={open}
      title={itemTitle ? `發布「${itemTitle}」` : import.meta.env.VITE_PRIVATE_PREVIEW ? '發布到私人預覽站' : '發布到官網'}
      onClose={onClose}
      busy={pending}
      size="lg"
      fallbackFocusRef={fallbackFocusRef}
    >
      {open && <PublishBody {...props} pending={pending} setPending={setPending} onClose={onClose} />}
    </ModalDialog>
  )
}

function PublishBody({
  draftVersion,
  everPublished,
  fieldLabels,
  loadPublishCheck,
  onPublish,
  onClose,
  pending,
  setPending,
}: Omit<Props, 'open' | 'itemTitle' | 'fallbackFocusRef'> & {
  pending: boolean
  setPending: (pending: boolean) => void
}) {
  const queryId = useId()
  // 每次開啟對話框都重新檢查（對話框關閉即卸載）
  const check = useQuery({
    queryKey: ['content', 'publish-check-dialog', queryId],
    queryFn: () => loadPublishCheck(),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })
  const [error, setError] = useState<string | null>(null)
  const [blockingIssues, setBlockingIssues] = useState<PublishIssue[] | null>(null)

  async function publish() {
    setPending(true)
    setError(null)
    setBlockingIssues(null)
    try {
      await onPublish()
      setPending(false)
      onClose()
    } catch (caught) {
      setPending(false)
      setBlockingIssues(issuesFromError(caught, fieldLabels))
      setError(workflowErrorMessage(caught, true))
    }
  }

  const issues = check.data?.issues ?? []
  const unchanged = check.data?.unchanged === true

  return (
    <div className="flex flex-col gap-4">
      <p>
        {import.meta.env.VITE_PRIVATE_PREVIEW
          ? `草稿（v${draftVersion}）只會發布到私人預覽站，正式網站不會變動。`
          : `目前草稿（v${draftVersion}）會成為官網的公開版本，並保留為新的版本紀錄。`}
        {everPublished ? '原公開版本仍可在版本紀錄查看與還原。' : '這是第一次發布，發布後網址代稱（slug）會固定。'}
      </p>
      {check.isPending && <LoadingState label="正在檢查必要欄位、圖片、引用與連結…" className="min-h-16" />}
      {check.isError && <LoadError error={check.error} onRetry={() => void check.refetch()} />}
      {unchanged && <p className="border-l-2 border-gold bg-paper-2 px-3 py-2">草稿與目前公開版本相同，已是目前版本；發布不會產生新版本。</p>}
      {issues.length > 0 && (
        <div>
          <p className="mb-2 font-medium text-vermilion">發布前需要先處理以下 {issues.length} 個項目：</p>
          <IssueList issues={issues} />
        </div>
      )}
      {check.data?.ok === true && !unchanged && <p className="text-[#3d6b47]">檢查通過：必要欄位、圖片、引用與連結都沒有問題。</p>}
      {blockingIssues && (
        <div role="alert">
          <p className="mb-2 font-medium text-vermilion">無法發布，請先處理：</p>
          <IssueList issues={blockingIssues} />
        </div>
      )}
      {error && !blockingIssues && (
        <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} disabled={pending} className="btn btn-outline btn-sm">
          取消
        </button>
        <button
          type="button"
          onClick={() => void publish()}
          disabled={pending || check.isFetching || issues.length > 0}
          aria-busy={pending}
          className="btn btn-primary btn-sm"
        >
          {pending ? '發布中…' : '發布'}
        </button>
      </div>
    </div>
  )
}
