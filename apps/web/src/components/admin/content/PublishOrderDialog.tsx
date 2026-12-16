import { useState } from 'react'
import { getErrorMessage, isForbidden } from '../../../lib/api/errors'
import ModalDialog from './ui/ModalDialog'
import SortableList, { type SortableItem } from './ui/SortableList'

const siteName = import.meta.env.VITE_PRIVATE_PREVIEW ? '私人預覽站' : '官網'

export interface OrderItem {
  id: string
  title: string
  meta?: string
}

interface Props {
  open: boolean
  kindLabel: string
  /** 已發布項目，依目前公開順序 */
  published: OrderItem[]
  /** 未發布項目（不在公開排序內，首次發布時加入） */
  unpublished: OrderItem[]
  onSubmit: (ids: string[]) => Promise<void>
  onClose: () => void
}

/**
 * 「發布排序」：只調整已發布項目的公開順序，不會把其他未發布的草稿一起發布。
 * 拖拉或用上移／下移按鈕（鍵盤、手機）調整，確認後一次送出。
 */
export default function PublishOrderDialog({ open, ...props }: Props) {
  return (
    <ModalDialog
      open={open}
      title={`${props.kindLabel}發布排序`}
      description={`調整${siteName}的顯示順序。只會更新已發布項目的公開順序，草稿中其他尚未發布的修改不會因此公開。`}
      onClose={props.onClose}
      size="lg"
    >
      {open && <OrderForm {...props} />}
    </ModalDialog>
  )
}

function OrderForm({ kindLabel, published, unpublished, onSubmit, onClose }: Omit<Props, 'open'>) {
  const [order, setOrder] = useState(() => published.map((item) => item.id))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const byId = new Map(published.map((item) => [item.id, item]))
  const changed = order.some((id, index) => published[index]?.id !== id)

  const items: SortableItem[] = order.flatMap((id) => {
    const item = byId.get(id)
    return item ? [{ id, title: item.title, name: item.title, meta: item.meta }] : []
  })

  async function submit() {
    setPending(true)
    setError(null)
    try {
      await onSubmit(order)
      onClose()
    } catch (caught) {
      setError(isForbidden(caught) ? '發布排序限管理員執行，您的帳號沒有權限。' : getErrorMessage(caught))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {items.length > 1 ? (
        <SortableList items={items} onReorder={setOrder} label={`已發布的${kindLabel}，依${siteName}顯示順序`} disabled={pending} />
      ) : (
        <p className="text-ink-soft">已發布的項目少於兩筆，不需要排序。</p>
      )}

      {unpublished.length > 0 && (
        <section aria-labelledby="unpublished-order-title">
          <h3 id="unpublished-order-title" className="font-medium">
            未發布（不在公開排序內）
          </h3>
          <p className="mt-1 text-[0.9375rem] text-ink-muted">這些項目以草稿中的位置供預覽，第一次發布時才加入{siteName}清單。</p>
          <ul className="mt-2 flex flex-col border-t border-line">
            {unpublished.map((item) => (
              <li key={item.id} className="border-b border-line px-2 py-2 text-ink-soft">
                {item.title}
                {item.meta && <span className="ml-2 text-sm text-ink-muted">{item.meta}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {error && (
        <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} disabled={pending} className="btn btn-outline btn-sm">
          取消
        </button>
        <button type="button" onClick={() => void submit()} disabled={pending || !changed} aria-busy={pending} className="btn btn-primary btn-sm">
          {pending ? '發布中…' : '發布新順序'}
        </button>
      </div>
    </div>
  )
}
