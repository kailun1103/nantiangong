import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, ImageOff, Search, X } from 'lucide-react'
import type { MediaListItem } from '../../../hooks/admin/media/api'
import { useMediaFacets, useMediaList } from '../../../hooks/admin/media/useMedia'
import { ApiError } from '../../../lib/api/errors'
import Pagination from '../ui/Pagination'
import { formatBytes, formatDimensions } from './mediaFormat'

interface Props {
  open: boolean
  /** 目前已選的媒體；開啟時預先選取 */
  initialSelectedId: string | null
  onClose: () => void
  onSelect: (item: MediaListItem) => void
}

const PAGE_SIZE = 20

/**
 * 選圖對話框（原生 <dialog> showModal，掛在 body 下，避免在內容表單內按 Enter 送出表單）。
 * 只列出處理完成（READY）且未回收的圖片；方向鍵在圖片間移動，Enter 直接選用。
 */
export default function MediaPickerDialog(props: Props) {
  // SSR 或關閉時不渲染；開啟時才建立 portal
  if (!props.open || typeof document === 'undefined') return null
  return createPortal(<PickerDialog {...props} />, document.body)
}

function PickerDialog({ initialSelectedId, onClose, onSelect }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const searchId = useId()
  const categoryId = useId()

  const [searchText, setSearchText] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId)
  const [selectedItem, setSelectedItem] = useState<MediaListItem | null>(null)

  const list = useMediaList({ status: 'READY', q: q || undefined, category: category || undefined, page, pageSize: PAGE_SIZE })
  const facets = useMediaFacets()
  const items = list.data?.items ?? []

  // 開啟：記下觸發按鈕並以 modal 顯示；關閉（卸載）時把焦點還回去
  useEffect(() => {
    const dialog = dialogRef.current
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (dialog && !dialog.open) dialog.showModal()
    searchRef.current?.focus()
    return () => {
      if (dialog?.open) dialog.close()
      const target = returnFocusRef.current
      if (target?.isConnected) target.focus()
    }
  }, [])

  // 搜尋輸入停頓後才查詢
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(searchText.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchText])

  // 已選項目在目前頁面時同步最新資料（預覽用）
  const visibleSelected = items.find((item) => item.id === selectedId) ?? null
  const preview = visibleSelected ?? (selectedItem?.id === selectedId ? selectedItem : null)

  function select(item: MediaListItem) {
    setSelectedId(item.id)
    setSelectedItem(item)
  }

  function confirm() {
    if (preview) onSelect(preview)
  }

  function focusOption(index: number) {
    const options = listRef.current?.querySelectorAll<HTMLElement>('[role="option"]')
    const target = options?.[index]
    const item = items[index]
    if (target && item) {
      target.focus()
      select(item)
    }
  }

  function columnCount(): number {
    const grid = listRef.current
    if (!grid) return 1
    const columns = window.getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length
    return Math.max(1, columns)
  }

  function onOptionKeyDown(event: KeyboardEvent<HTMLDivElement>, index: number) {
    const last = items.length - 1
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: index + columnCount(),
      ArrowUp: index - columnCount(),
      Home: 0,
      End: last,
    }
    const next = moves[event.key]
    if (next !== undefined) {
      event.preventDefault()
      focusOption(Math.min(last, Math.max(0, next)))
      return
    }
    const item = items[index]
    if (!item) return
    if (event.key === ' ') {
      event.preventDefault()
      select(item)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      onSelect(item)
    }
  }

  // 可聚焦的選項：已選的那一個，否則第一個（roving tabindex）
  const tabbableId = items.some((item) => item.id === selectedId) ? selectedId : (items[0]?.id ?? null)
  const listError = list.error
  const categories = facets.data?.categories ?? []

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-paper p-0 text-ink backdrop:bg-ink/40 sm:m-auto sm:h-[min(52rem,calc(100dvh-2rem))] sm:w-[min(68rem,calc(100vw-2rem))] sm:border sm:border-line-strong sm:shadow-[0_24px_60px_-20px_rgb(43_43_43/0.45)]"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-6">
          <h2 id={titleId} className="text-xl tracking-[0.06em]">
            選擇圖片
          </h2>
          <button type="button" onClick={onClose} className="btn btn-sm btn-outline min-w-10 px-2" aria-label="關閉選擇圖片">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-4 gap-y-2 border-b border-line px-4 py-3 sm:flex sm:gap-3 sm:px-6">
          <div className="col-span-2 min-w-0 flex-1">
            <label htmlFor={searchId} className="text-sm font-medium">
              搜尋
            </label>
            <div className="relative mt-1">
              <Search size={18} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
              <input
                ref={searchRef}
                id={searchId}
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="名稱或原檔名"
                className="field min-h-11 py-2 pl-10"
                maxLength={100}
              />
            </div>
          </div>
          <div className="min-w-0 sm:w-48">
            <label htmlFor={categoryId} className="text-sm font-medium">
              分類
            </label>
            <select
              id={categoryId}
              value={category}
              onChange={(event) => {
                setCategory(event.target.value)
                setPage(1)
              }}
              className="field mt-1 min-h-11 py-2"
            >
              <option value="">全部分類</option>
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <a
            href="/admin/media"
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 items-center gap-1 text-[0.9375rem] text-vermilion underline-offset-4 hover:underline"
          >
            到媒體庫上傳
            <ExternalLink size={16} aria-hidden="true" />
            <span className="sr-only">（另開分頁）</span>
          </a>
        </div>

        <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_18rem] md:grid-rows-1">
          <div className="min-h-0 overflow-y-auto px-4 py-4 sm:px-6">
            {listError ? (
              <div role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
                {listError instanceof ApiError || listError instanceof Error ? listError.message : '無法載入圖片'}
                <button type="button" onClick={() => void list.refetch()} className="btn btn-sm btn-outline ml-3">
                  重新載入
                </button>
              </div>
            ) : list.data === undefined ? (
              <p role="status" className="py-10 text-center text-ink-muted">
                載入中…
              </p>
            ) : items.length === 0 ? (
              <p role="status" className="py-10 text-center text-ink-muted">
                {q || category ? '沒有符合條件的圖片' : '媒體庫還沒有可使用的圖片'}
              </p>
            ) : (
              <>
                <div
                  ref={listRef}
                  role="listbox"
                  aria-label="可選用的圖片"
                  aria-busy={list.isFetching}
                  className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
                >
                  {items.map((item, index) => {
                    const selected = item.id === selectedId
                    return (
                      <div
                        key={item.id}
                        role="option"
                        aria-selected={selected}
                        aria-label={item.title}
                        tabIndex={item.id === tabbableId ? 0 : -1}
                        onClick={() => select(item)}
                        onDoubleClick={() => onSelect(item)}
                        onKeyDown={(event) => onOptionKeyDown(event, index)}
                        className={`cursor-pointer border-2 bg-paper-2 p-1 outline-offset-2 transition-colors ${
                          selected ? 'border-vermilion' : 'border-transparent hover:border-line-strong'
                        }`}
                      >
                        <div className="aspect-square overflow-hidden bg-paper-3">
                          {item.thumbnailUrl ? (
                            <img src={item.thumbnailUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                          ) : (
                            <span className="flex h-full items-center justify-center text-ink-muted">
                              <ImageOff size={24} aria-hidden="true" />
                            </span>
                          )}
                        </div>
                        <p className="mt-1 truncate px-1 text-sm" title={item.title}>
                          {item.title}
                        </p>
                      </div>
                    )
                  })}
                </div>
                {list.data.meta.total > PAGE_SIZE && (
                  <Pagination
                    page={page}
                    pageSize={PAGE_SIZE}
                    total={list.data.meta.total}
                    onPageChange={(next) => setPage(next)}
                    className="mt-4"
                  />
                )}
              </>
            )}
          </div>

          <aside aria-label="已選圖片" className="border-t border-line bg-paper-2/60 px-4 py-3 sm:px-6 md:overflow-y-auto md:border-t-0 md:border-l md:py-4">
            {preview ? (
              <div className="flex gap-3 md:flex-col">
                <img
                  src={preview.previewUrl ?? preview.thumbnailUrl ?? ''}
                  alt=""
                  className="h-20 w-28 shrink-0 bg-paper-3 object-contain md:h-auto md:max-h-56 md:w-full"
                />
                <dl className="min-w-0 text-sm">
                  <dt className="sr-only">名稱</dt>
                  <dd className="truncate text-base font-medium" title={preview.title}>
                    {preview.title}
                  </dd>
                  <dt className="sr-only">尺寸與大小</dt>
                  <dd className="text-ink-muted">
                    {formatDimensions(preview.width, preview.height)}・{formatBytes(preview.bytes)}
                  </dd>
                  {preview.originalFilename !== preview.title && (
                    <>
                      <dt className="sr-only">原檔名</dt>
                      <dd className="truncate text-ink-muted">{preview.originalFilename}</dd>
                    </>
                  )}
                  <dt className="mt-1 text-ink-muted max-md:sr-only">預設替代文字</dt>
                  <dd className="line-clamp-2 max-md:hidden">{preview.defaultAlt || '（未設定）'}</dd>
                </dl>
              </div>
            ) : (
              <p className="text-sm text-ink-muted">點選一張圖片查看預覽。</p>
            )}
          </aside>
        </div>

        <footer className="flex flex-col-reverse gap-3 border-t border-line px-4 py-3 sm:flex-row sm:justify-end sm:px-6">
          <button type="button" onClick={onClose} className="btn btn-sm btn-outline">
            取消
          </button>
          <button type="button" onClick={confirm} disabled={!preview} className="btn btn-sm btn-primary">
            使用這張圖片
          </button>
        </footer>
      </div>
    </dialog>
  )
}
