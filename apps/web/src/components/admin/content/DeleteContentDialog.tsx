import { useState, type RefObject } from 'react'
import { Link } from 'react-router'
import type { ContentListItem } from '../../../hooks/admin/content/parse'
import { useDeleteContent } from '../../../hooks/admin/content/useContent'
import type { ApiContentKind } from '../../../pages/admin/content/kinds'
import ConfirmDialog from '../ui/ConfirmDialog'
import { useToast } from '../ui/useToast'
import { describeDeleteError, type DeleteFailure } from './model/deleteError'

export type DeleteContentTarget = Pick<ContentListItem, 'id' | 'title' | 'draftVersion'>

interface Props {
  apiKind: ApiContentKind
  /** 單筆項目名稱（活動、服務、神明、道長） */
  itemLabel: string
  /** 要刪除的項目；null 時關閉。版本衝突後呼叫端傳入重新取得的資料（最新草稿版本） */
  target: DeleteContentTarget | null
  onClose: () => void
  /** 刪除成功：呼叫端在同一次更新中移除該列並關閉對話框，焦點才會改到 fallbackFocusRef */
  onDeleted: (target: DeleteContentTarget) => void
  /** 列表資料已過時（版本衝突、已被刪除）：呼叫端重新取得列表 */
  onStale: () => void
  /** 觸發按鈕隨該列移除後的焦點去處 */
  fallbackFocusRef?: RefObject<HTMLElement | null>
}

/**
 * 主管永久刪除從未發布過的內容（列表的「刪除」）。
 * 沿用下架、封存與照片永久刪除的確認對話框：危險樣式、開啟時焦點在「取消」、失敗時保持開啟並顯示原因。
 */
export default function DeleteContentDialog({ apiKind, itemLabel, target, onClose, onDeleted, onStale, fallbackFocusRef }: Props) {
  const remove = useDeleteContent(apiKind)
  const toast = useToast()
  const [failure, setFailure] = useState<DeleteFailure | null>(null)
  const title = target ? target.title || `未命名${itemLabel}` : ''

  function close() {
    if (remove.isPending) return
    setFailure(null)
    onClose()
  }

  async function confirm() {
    if (!target || remove.isPending) return
    setFailure(null)
    try {
      await remove.mutateAsync({ id: target.id, expectedVersion: target.draftVersion })
    } catch (error) {
      const next = describeDeleteError(error, itemLabel)
      setFailure(next)
      if (next.refreshList) onStale()
      return
    }
    onDeleted(target)
    toast.success('已刪除', `「${title}」已永久刪除。`)
  }

  return (
    <ConfirmDialog
      open={target !== null}
      tone="danger"
      title={`刪除「${title}」？`}
      description={
        <p>
          這筆{itemLabel}從沒發布過。刪除後，草稿和所有版本紀錄都會永久移除，<strong>無法復原</strong>。
        </p>
      }
      confirmLabel="永久刪除"
      pending={remove.isPending}
      error={failure ? <DeleteFailureMessage failure={failure} /> : undefined}
      onConfirm={() => void confirm()}
      onCancel={close}
      fallbackFocusRef={fallbackFocusRef}
    />
  )
}

function DeleteFailureMessage({ failure }: { failure: DeleteFailure }) {
  return (
    <>
      <p>{failure.message}</p>
      {failure.references.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {failure.references.map((reference, index) => (
            <li key={index}>
              <Link to={reference.href} className="text-vermilion underline underline-offset-4">
                {reference.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
