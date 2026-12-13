import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronRight, ImageOff, RotateCcw, Search, Upload, X } from 'lucide-react'
import { mediaVariantUrl, type MediaListItem } from '../../../hooks/admin/media/api'
import { useMediaDetail, useMediaFacets, useMediaList } from '../../../hooks/admin/media/useMedia'
import { ACCEPT_ATTRIBUTE, UPLOAD_STATE_LABELS, canRetryUpload, type UploadItem, type UploadItemState } from '../../../hooks/admin/media/uploadQueue'
import { useUploadQueue } from '../../../hooks/admin/media/useUploadQueue'
import { ApiError } from '../../../lib/api/errors'
import Pagination from '../ui/Pagination'
import StatusBadge, { type StatusTone } from '../ui/StatusBadge'
import MediaDisplayEditor from './MediaDisplayEditor'
import { clampFocal, formatBytes, formatDimensions, type MediaAspect, type MediaDisplay, type UsagePreview } from './mediaFormat'

export type PickerStep = 'select' | 'adjust'

interface Props {
  open: boolean
  /** 目前使用中的圖片與顯示設定；開啟時預先選取 */
  current: { mediaId: string; display: MediaDisplay } | null
  /** 開啟時的步驟：select 先選圖；adjust 直接調整目前這張（需有 current） */
  initialStep?: PickerStep
  /** 是否有「調整顯示」步驟（長文內的圖片不裁切，不需要） */
  adjustable?: boolean
  /** 此用途的版面比例（裁切預覽用） */
  aspect?: MediaAspect
  previews?: readonly UsagePreview[]
  onClose: () => void
  /** 選定圖片；display 為此用途的焦點與放大倍率（adjustable 為 false 時為 null） */
  onConfirm: (item: MediaListItem, display: MediaDisplay | null) => void
}

const PAGE_SIZE = 20

const UPLOAD_TONES: Record<UploadItemState, StatusTone> = {
  queued: 'muted',
  uploading: 'info',
  processing: 'info',
  ready: 'success',
  duplicate: 'neutral',
  failed: 'danger',
  rejected: 'danger',
}

/**
 * 選圖對話框（原生 <dialog> showModal，掛在 body 下，避免在內容表單內按 Enter 送出表單）。
 * 步驟一選圖：只列出處理完成（READY）且未回收的圖片，可直接上傳（完成後列表自動更新並選取新圖）；
 * 方向鍵在圖片間移動，Enter 進入下一步。步驟二調整顯示：焦點、放大倍率與官網各版面的裁切預覽。
 */
export default function MediaPickerDialog(props: Props) {
  // SSR 或關閉時不渲染；開啟時才建立 portal
  if (!props.open || typeof document === 'undefined') return null
  return createPortal(<PickerDialog {...props} />, document.body)
}

function isUsable(item: MediaListItem): boolean {
  return item.status === 'READY' && item.trashedAt === null
}

function defaultDisplay(item: MediaListItem): MediaDisplay {
  return { focalX: clampFocal(item.focalX), focalY: clampFocal(item.focalY), zoom: 1 }
}

function PickerDialog({ current, initialStep = 'select', adjustable = true, aspect, previews, onClose, onConfirm }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const titleId = useId()
  const searchId = useId()
  const categoryId = useId()
  const uploadHintId = useId()

  const [step, setStep] = useState<PickerStep>(adjustable && initialStep === 'adjust' && current ? 'adjust' : 'select')
  const [searchText, setSearchText] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<string | null>(current?.mediaId ?? null)
  const [selectedItem, setSelectedItem] = useState<MediaListItem | null>(null)
  // 調整中的顯示設定與它屬於哪一張圖（回上一步換圖後重新帶入該圖的預設）
  const [display, setDisplay] = useState<MediaDisplay | null>(current?.display ?? null)
  const [displayFor, setDisplayFor] = useState<string | null>(current?.mediaId ?? null)
  const [dragging, setDragging] = useState(false)
  const [confirmingClose, setConfirmingClose] = useState(false)

  const list = useMediaList(
    { status: 'READY', q: q || undefined, category: category || undefined, page, pageSize: PAGE_SIZE },
    { enabled: step === 'select' },
  )
  const facets = useMediaFacets()
  const items = list.data?.items ?? []

  const queue = useUploadQueue({
    // 上傳完成：清除篩選回到第一頁（新圖排在最前），並選取剛上傳的圖
    onReady: (media) => {
      setSearchText('')
      setQ('')
      setCategory('')
      setPage(1)
      select(media)
    },
  })

  // 開啟：記下觸發按鈕並以 modal 顯示；關閉（卸載）時把焦點還回去
  useEffect(() => {
    const dialog = dialogRef.current
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
      const target = returnFocusRef.current
      if (target?.isConnected) target.focus()
    }
  }, [])

  // 進入每個步驟時：選圖步驟聚焦搜尋框，調整步驟聚焦標題（讀出目前的步驟）
  useEffect(() => {
    if (step === 'select') searchRef.current?.focus()
    else titleRef.current?.focus()
  }, [step])

  // 搜尋輸入停頓後才查詢
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQ(searchText.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [searchText])

  // 已選項目在目前頁面時同步最新資料；不在目前頁面（例如原本使用中的圖片）時另外讀取
  const visibleSelected = items.find((item) => item.id === selectedId) ?? null
  const known = visibleSelected ?? (selectedItem?.id === selectedId ? selectedItem : null)
  const detail = useMediaDetail(known === null ? selectedId : null)
  const active: MediaListItem | null = known ?? (detail.data && detail.data.id === selectedId ? detail.data : null)
  const activeUsable = active !== null && isUsable(active)
  const activeDisplay = active && displayFor === active.id && display ? display : active ? defaultDisplay(active) : null

  function select(item: MediaListItem) {
    setSelectedId(item.id)
    setSelectedItem(item)
  }

  function goToAdjust(item: MediaListItem) {
    select(item)
    if (displayFor !== item.id) {
      setDisplay(current?.mediaId === item.id ? current.display : defaultDisplay(item))
      setDisplayFor(item.id)
    }
    setStep('adjust')
  }

  /** 選圖步驟的主要動作：可調整時進入下一步，否則直接選用 */
  function proceed(item: MediaListItem) {
    if (!isUsable(item)) return
    if (adjustable) goToAdjust(item)
    else onConfirm(item, null)
  }

  function confirm() {
    if (!active || !activeUsable) return
    onConfirm(active, adjustable ? activeDisplay : null)
  }

  // 還有檔案在上傳時，關閉前先確認（關閉會中斷上傳）
  function requestClose() {
    if (queue.busy) setConfirmingClose(true)
    else onClose()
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
      proceed(item)
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    queue.addFiles(Array.from(event.dataTransfer.files))
  }

  // 可聚焦的選項：已選的那一個，否則第一個（roving tabindex）
  const tabbableId = items.some((item) => item.id === selectedId) ? selectedId : (items[0]?.id ?? null)
  const listError = list.error
  const categories = facets.data?.categories ?? []
  const hasFinishedUploads = queue.items.some((item) => item.state === 'ready' || item.state === 'duplicate')

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        requestClose()
      }}
      // overflow-hidden：外框不捲動（瀏覽器預設 dialog 為 overflow:auto），只有圖片列表與調整區自己捲動
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-paper p-0 text-ink backdrop:bg-ink/40 sm:m-auto sm:h-[min(52rem,calc(100dvh-2rem))] sm:w-[min(68rem,calc(100vw-2rem))] sm:border sm:border-line-strong sm:shadow-[0_24px_60px_-20px_rgb(43_43_43/0.45)]"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-baseline gap-4">
            <h2 id={titleId} ref={titleRef} tabIndex={-1} className="text-xl tracking-[0.06em] outline-none">
              {step === 'select' ? '選擇圖片' : '調整顯示'}
            </h2>
            {adjustable && (
              <ol aria-label="步驟" className="hidden items-center gap-1.5 text-sm text-ink-muted sm:flex">
                <li aria-current={step === 'select' ? 'step' : undefined} className={step === 'select' ? 'font-medium text-ink' : ''}>
                  1 選擇圖片
                </li>
                <li aria-current={step === 'adjust' ? 'step' : undefined} className={`flex items-center gap-1.5 ${step === 'adjust' ? 'font-medium text-ink' : ''}`}>
                  <ChevronRight size={14} aria-hidden="true" className="text-ink-muted" />2 調整顯示
                </li>
              </ol>
            )}
          </div>
          <button type="button" onClick={requestClose} className="btn btn-sm btn-outline min-w-10 px-2" aria-label="關閉選擇圖片">
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {step === 'select' ? (
          <>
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
              <label className="btn btn-sm btn-outline min-h-11 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-vermilion">
                <input
                  type="file"
                  multiple
                  accept={ACCEPT_ATTRIBUTE}
                  aria-describedby={uploadHintId}
                  className="sr-only"
                  onChange={(event) => {
                    queue.addFiles(Array.from(event.target.files ?? []))
                    // 清空後可再次選同一個檔案
                    event.target.value = ''
                  }}
                />
                <Upload size={18} aria-hidden="true" />
                上傳照片
              </label>
              <p id={uploadHintId} className={import.meta.env.VITE_PRIVATE_PREVIEW ? 'col-span-full text-sm text-ink-muted' : 'sr-only'}>
                {import.meta.env.VITE_PRIVATE_PREVIEW
                  ? '預覽站只保存長邊 960 像素以內的縮圖，請自行保留原檔。'
                  : '可一次選多張，接受 JPEG、PNG、WebP；也可以把照片拖放到圖片列表上傳。上傳完成後會自動選取。'}
              </p>
            </div>

            {queue.items.length > 0 && (
              <div className="border-b border-line bg-paper-2/60 px-4 py-2 sm:px-6">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium">上傳清單</p>
                  {hasFinishedUploads && (
                    <button type="button" onClick={queue.clearFinished} className="text-sm text-vermilion underline-offset-4 hover:underline">
                      清除已完成
                    </button>
                  )}
                </div>
                <ul aria-label="上傳清單" aria-live="polite" className="max-h-24 divide-y divide-line overflow-y-auto">
                  {queue.items.map((item) => (
                    <UploadRow
                      key={item.key}
                      item={item}
                      onRetryUpload={() => queue.retryUpload(item)}
                      onRetryProcessing={() => void queue.retryProcessing(item)}
                      onRemove={() => queue.remove(item.key)}
                    />
                  ))}
                </ul>
              </div>
            )}

            <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_18rem] md:grid-rows-1">
              <div
                onDragEnter={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
                }}
                onDrop={onDrop}
                className={`relative min-h-0 overflow-y-auto px-4 py-4 sm:px-6 ${dragging ? 'bg-[#fbf0ee] outline-2 -outline-offset-4 outline-vermilion outline-dashed' : ''}`}
              >
                {dragging && (
                  <p aria-hidden="true" className="pointer-events-none sticky top-0 z-10 mb-3 bg-vermilion px-3 py-2 text-center text-sm text-white">
                    放開即可上傳
                  </p>
                )}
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
                    {q || category ? '沒有符合條件的圖片' : '媒體庫還沒有可使用的圖片，按「上傳照片」或把照片拖放到這裡。'}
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
                            onDoubleClick={() => proceed(item)}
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
                {active ? (
                  <div className="flex gap-3 md:flex-col">
                    <img
                      src={active.previewUrl ?? active.thumbnailUrl ?? ''}
                      alt=""
                      className="h-20 w-28 shrink-0 bg-paper-3 object-contain md:h-auto md:max-h-56 md:w-full"
                    />
                    <dl className="min-w-0 text-sm">
                      <dt className="sr-only">名稱</dt>
                      <dd className="truncate text-base font-medium" title={active.title}>
                        {active.title}
                      </dd>
                      <dt className="sr-only">尺寸與大小</dt>
                      <dd className="text-ink-muted">
                        {formatDimensions(active.width, active.height)}・{formatBytes(active.bytes)}
                      </dd>
                      {active.originalFilename !== active.title && (
                        <>
                          <dt className="sr-only">原檔名</dt>
                          <dd className="truncate text-ink-muted">{active.originalFilename}</dd>
                        </>
                      )}
                      <dt className="mt-1 text-ink-muted max-md:sr-only">預設替代文字</dt>
                      <dd className="line-clamp-2 max-md:hidden">{active.defaultAlt || '（未設定）'}</dd>
                      {!activeUsable && (
                        <dd className="mt-1 text-vermilion">{active.trashedAt ? '這張圖片已移到回收桶，請改選其他圖片。' : '這張圖片尚未處理完成。'}</dd>
                      )}
                    </dl>
                  </div>
                ) : (
                  <p className="text-sm text-ink-muted">點選一張圖片查看預覽。</p>
                )}
              </aside>
            </div>
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            {active && activeDisplay ? (
              <>
                <p className="mb-3 min-w-0 truncate text-sm text-ink-muted" title={active.title}>
                  <span className="font-medium text-ink">{active.title}</span>・{formatDimensions(active.width, active.height)}
                </p>
                {!activeUsable && (
                  <p role="alert" className="mb-3 border-l-2 border-vermilion bg-[#fbf0ee] px-3 py-2 text-[0.9375rem] text-ink-soft">
                    {active.trashedAt ? '這張圖片已移到回收桶，請重新選圖。' : '這張圖片尚未處理完成，請重新選圖。'}
                  </p>
                )}
                <MediaDisplayEditor
                  src={mediaVariantUrl(active.id, 'w960')}
                  imageLabel={active.title}
                  value={activeDisplay}
                  onChange={(next) => {
                    setDisplay(next)
                    setDisplayFor(active.id)
                  }}
                  onReset={() => {
                    setDisplay(defaultDisplay(active))
                    setDisplayFor(active.id)
                  }}
                  aspect={aspect}
                  previews={previews}
                />
              </>
            ) : detail.error ? (
              <p role="alert" className="border-l-2 border-vermilion bg-[#fbf0ee] px-4 py-3 text-ink-soft">
                {detail.error instanceof ApiError && detail.error.status === 404 ? '找不到這張圖片，請重新選圖。' : '無法載入圖片資訊。'}
              </p>
            ) : (
              <p role="status" className="py-10 text-center text-ink-muted">
                載入中…
              </p>
            )}
          </div>
        )}

        <footer className="border-t border-line px-4 py-3 sm:px-6">
          {confirmingClose && queue.busy ? (
            <div role="alert" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[0.9375rem] text-ink-soft">照片還在上傳，關閉會中斷上傳。</p>
              <div className="flex flex-col-reverse gap-3 sm:flex-row">
                <button type="button" onClick={onClose} className="btn btn-sm btn-outline">
                  仍要關閉
                </button>
                <button type="button" onClick={() => setConfirmingClose(false)} className="btn btn-sm btn-primary">
                  繼續上傳
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
              {step === 'adjust' && (
                <button type="button" onClick={() => setStep('select')} className="btn btn-sm btn-outline sm:mr-auto">
                  <ArrowLeft size={16} aria-hidden="true" />
                  重新選圖
                </button>
              )}
              <div className="flex flex-col-reverse gap-3 sm:ml-auto sm:flex-row">
                <button type="button" onClick={requestClose} className="btn btn-sm btn-outline">
                  取消
                </button>
                {step === 'select' && adjustable ? (
                  <button type="button" onClick={() => active && proceed(active)} disabled={!activeUsable} className="btn btn-sm btn-primary">
                    下一步：調整顯示
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                ) : (
                  <button type="button" onClick={confirm} disabled={!activeUsable} className="btn btn-sm btn-primary">
                    使用這張圖片
                  </button>
                )}
              </div>
            </div>
          )}
        </footer>
      </div>
    </dialog>
  )
}

function UploadRow({
  item,
  onRetryUpload,
  onRetryProcessing,
  onRemove,
}: {
  item: UploadItem
  onRetryUpload: () => void
  onRetryProcessing: () => void
  onRemove: () => void
}) {
  const name = item.file.name
  const failed = item.state === 'failed' || item.state === 'rejected'
  const canRemove = failed || item.state === 'queued'
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-sm">
      <span className="min-w-0 flex-1 truncate" title={name}>
        {name}
        {item.message && <span className={failed ? 'text-vermilion' : 'text-ink-muted'}>・{item.message}</span>}
      </span>
      {item.state === 'uploading' && (
        <progress value={Math.round(item.progress * 100)} max={100} aria-label={`${name} 上傳進度`} className="h-1.5 w-24 accent-vermilion" />
      )}
      <StatusBadge tone={UPLOAD_TONES[item.state]}>
        {UPLOAD_STATE_LABELS[item.state]}
        {item.state === 'uploading' && ` ${Math.round(item.progress * 100)}%`}
      </StatusBadge>
      {canRetryUpload(item) && (
        <button type="button" onClick={onRetryUpload} className="inline-flex min-h-9 items-center gap-1 text-vermilion underline-offset-4 hover:underline">
          <RotateCcw size={14} aria-hidden="true" />
          重試<span className="sr-only">上傳 {name}</span>
        </button>
      )}
      {item.state === 'failed' && (
        <button type="button" onClick={onRetryProcessing} className="inline-flex min-h-9 items-center gap-1 text-vermilion underline-offset-4 hover:underline">
          <RotateCcw size={14} aria-hidden="true" />
          重試<span className="sr-only">處理 {name}</span>
        </button>
      )}
      {canRemove && (
        <button type="button" onClick={onRemove} className="inline-flex size-9 items-center justify-center text-ink-muted hover:text-ink" aria-label={`從清單移除 ${name}`}>
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </li>
  )
}
