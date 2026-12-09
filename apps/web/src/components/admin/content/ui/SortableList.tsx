import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'

export interface SortableItem {
  id: string
  title: ReactNode
  /** 讀屏與移動提示使用的純文字名稱 */
  name: string
  meta?: ReactNode
  /** 項目右側的額外控制（例如顯示開關） */
  extra?: ReactNode
}

interface Props {
  items: SortableItem[]
  onReorder: (ids: string[]) => void
  label: string
  disabled?: boolean
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/**
 * 可排序清單：每項有「上移／下移」按鈕（鍵盤與手機可用），桌面另可拖拉。
 * 移動後焦點留在同一項目的按鈕上，並以 aria-live 播報新位置。
 */
export default function SortableList({ items, onReorder, label, disabled = false }: Props) {
  const listRef = useRef<HTMLOListElement>(null)
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState('')

  function reorder(from: number, to: number, focusSelector?: string) {
    if (to < 0 || to >= items.length || from === to) return
    const next = moveItem(items, from, to)
    onReorder(next.map((item) => item.id))
    setAnnouncement(`「${items[from].name}」移到第 ${to + 1} 位，共 ${items.length} 項`)
    if (focusSelector) {
      const id = items[from].id
      requestAnimationFrame(() => {
        const row = listRef.current?.querySelector<HTMLElement>(`[data-sort-id="${CSS.escape(id)}"]`)
        const target = row?.querySelector<HTMLButtonElement>(`${focusSelector}:not(:disabled)`) ?? row?.querySelector<HTMLButtonElement>('button:not(:disabled)')
        target?.focus()
      })
    }
  }

  function onDrop(e: DragEvent<HTMLLIElement>, index: number) {
    e.preventDefault()
    if (dragIndex !== null) reorder(dragIndex, index)
    setDragIndex(null)
    setOverIndex(null)
  }

  return (
    <>
      <ol ref={listRef} aria-label={label} className="flex flex-col border-t border-line">
        {items.map((item, index) => (
          <li
            key={item.id}
            data-sort-id={item.id}
            draggable={!disabled}
            onDragStart={(e) => {
              setDragIndex(index)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', item.name)
            }}
            onDragOver={(e) => {
              if (dragIndex === null) return
              e.preventDefault()
              setOverIndex(index)
            }}
            onDragLeave={() => setOverIndex((current) => (current === index ? null : current))}
            onDrop={(e) => onDrop(e, index)}
            onDragEnd={() => {
              setDragIndex(null)
              setOverIndex(null)
            }}
            className={`flex items-center gap-3 border-b border-line bg-white px-2 py-2.5 ${dragIndex === index ? 'opacity-50' : ''} ${
              overIndex === index && dragIndex !== index ? 'outline-2 -outline-offset-2 outline-vermilion outline-dashed' : ''
            }`}
          >
            <GripVertical size={18} aria-hidden="true" className={`hidden shrink-0 text-ink-muted md:block ${disabled ? 'opacity-30' : 'cursor-grab'}`} />
            <span className="w-7 shrink-0 text-right text-ink-muted tabular-nums">{index + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="break-words">{item.title}</div>
              {item.meta && <div className="text-sm text-ink-muted">{item.meta}</div>}
            </div>
            {item.extra}
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                data-move="up"
                disabled={disabled || index === 0}
                onClick={() => reorder(index, index - 1, '[data-move="up"]')}
                className="inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-ink disabled:opacity-40 max-sm:size-11"
              >
                <ArrowUp size={16} aria-hidden="true" />
                <span className="sr-only">上移 {item.name}</span>
              </button>
              <button
                type="button"
                data-move="down"
                disabled={disabled || index === items.length - 1}
                onClick={() => reorder(index, index + 1, '[data-move="down"]')}
                className="inline-flex size-10 items-center justify-center rounded-[2px] border border-line-strong text-ink-soft hover:border-ink disabled:opacity-40 max-sm:size-11"
              >
                <ArrowDown size={16} aria-hidden="true" />
                <span className="sr-only">下移 {item.name}</span>
              </button>
            </div>
          </li>
        ))}
      </ol>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  )
}
