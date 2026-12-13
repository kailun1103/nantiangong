import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { AlertTriangle, Crop, ImagePlus, Repeat, Trash2 } from 'lucide-react'
import type { MediaListItem } from '../../../hooks/admin/media/api'
import { mediaVariantUrl } from '../../../hooks/admin/media/api'
import { useMediaDetail } from '../../../hooks/admin/media/useMedia'
import { ApiError } from '../../../lib/api/errors'
import { textLength } from '../../../lib/textLength'
import CropPreviews from './CropPreviews'
import MediaPickerDialog, { type PickerStep } from './MediaPickerDialog'
import { clampFocal, clampZoom, formatDimensions, formatFocal, formatZoom, type MediaAspect, type MediaDisplay, type UsagePreview } from './mediaFormat'

/** 內容 payload 中的圖片引用：媒體 id＋此用途的替代文字、焦點（0–1）與放大倍率（1–3） */
export interface MediaRef {
  mediaId: string
  alt: string
  focalX: number
  focalY: number
  zoom: number
}

export type { MediaAspect, UsagePreview }

interface Props {
  value: MediaRef | null
  onChange: (next: MediaRef | null) => void
  /** 用途比例：決定裁切預覽的主要比例（沒有傳 previews 時使用） */
  aspect?: 'hero' | 'square' | 'portrait' | 'cover'
  /** 此用途在官網的實際比例，例如 [{ label: '手機', ratio: '4 / 3' }, { label: '桌面', ratio: '5 / 4' }]；有傳入時裁切預覽只顯示這些 */
  previews?: readonly UsagePreview[]
  /** 是否可調整焦點與放大（長文內的圖片不裁切，設為 false） */
  adjustable?: boolean
  /** 替代文字必填（例如長文內的圖片）：標籤標示「必填」並設定 aria-required；預設只標示「此用途」 */
  altRequired?: boolean
  /** 替代文字的錯誤訊息（由外層檢查）：顯示在欄位下方，欄位標示為錯誤並由 aria-describedby 讀出 */
  altError?: string
}

const ALT_MAX = 200

/**
 * 選圖元件：開啟媒體庫選圖（可直接上傳），選圖後在同一個對話框調整此用途的焦點與放大倍率並看官網裁切預覽；
 * 表單上可補替代文字、看目前的裁切結果。這些設定只存在內容草稿，發布時隨版本固化；不修改媒體庫的預設值與原圖。
 */
export default function MediaPicker({ value, onChange, aspect, previews, adjustable = true, altRequired = false, altError }: Props) {
  // 對話框開啟時的步驟；null 為關閉
  const [openStep, setOpenStep] = useState<PickerStep | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  // 選圖或移除後，原本的按鈕（選擇圖片／更換圖片）會換成另一個，焦點移到新出現的對應按鈕，避免掉回頁首
  function focusAction(action: 'choose' | 'replace' | 'adjust') {
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>(`[data-picker-action="${action}"]`)?.focus())
  }

  function handleConfirm(item: MediaListItem, display: MediaDisplay | null) {
    const same = value !== null && value.mediaId === item.id
    onChange({
      mediaId: item.id,
      // 換圖時帶入媒體庫的預設值；同一張圖保留此用途已填的設定
      alt: same ? value.alt : item.defaultAlt,
      focalX: display ? display.focalX : same ? value.focalX : clampFocal(item.focalX),
      focalY: display ? display.focalY : same ? value.focalY : clampFocal(item.focalY),
      zoom: display ? clampZoom(display.zoom) : same ? value.zoom : 1,
    })
    focusAction(openStep === 'adjust' && same ? 'adjust' : 'replace')
    setOpenStep(null)
  }

  function handleRemove() {
    onChange(null)
    focusAction('choose')
  }

  return (
    <div ref={rootRef} className="min-w-0">
      {value === null ? (
        <div className="flex flex-col items-start gap-2 border border-dashed border-line-strong bg-paper-2/50 p-4">
          <p className="text-[0.9375rem] text-ink-muted">尚未選擇圖片</p>
          <button type="button" data-picker-action="choose" onClick={() => setOpenStep('select')} className="btn btn-sm btn-outline">
            <ImagePlus size={18} aria-hidden="true" />
            選擇圖片
          </button>
        </div>
      ) : (
        <SelectedMedia
          value={value}
          aspect={aspect}
          previews={previews}
          adjustable={adjustable}
          altRequired={altRequired}
          altError={altError}
          onChange={onChange}
          onRemove={handleRemove}
          onReplace={() => setOpenStep('select')}
          onAdjust={() => setOpenStep('adjust')}
        />
      )}
      <MediaPickerDialog
        open={openStep !== null}
        current={value ? { mediaId: value.mediaId, display: { focalX: value.focalX, focalY: value.focalY, zoom: value.zoom } } : null}
        initialStep={openStep ?? 'select'}
        adjustable={adjustable}
        aspect={aspect}
        previews={previews}
        onClose={() => setOpenStep(null)}
        onConfirm={handleConfirm}
      />
    </div>
  )
}

function SelectedMedia({
  value,
  aspect,
  previews,
  adjustable,
  altRequired,
  altError,
  onChange,
  onRemove,
  onReplace,
  onAdjust,
}: {
  value: MediaRef
  aspect: MediaAspect | undefined
  previews: readonly UsagePreview[] | undefined
  adjustable: boolean
  altRequired: boolean
  altError: string | undefined
  onChange: (next: MediaRef) => void
  onRemove: () => void
  onReplace: () => void
  onAdjust: () => void
}) {
  const detail = useMediaDetail(value.mediaId)
  const altId = useId()
  const media = detail.data
  const previewSrc = mediaVariantUrl(value.mediaId, 'w960')
  const notFound = detail.error instanceof ApiError && detail.error.status === 404
  const unavailable = notFound || (media !== undefined && (media.status !== 'READY' || media.trashedAt !== null))

  // 替代文字欄位按 Enter 不送出外層內容表單
  function preventEnterSubmit(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') event.preventDefault()
  }

  return (
    <div className="flex flex-col gap-4 border border-line bg-paper p-3 sm:p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="truncate font-medium" title={media?.title}>
            {media ? media.title : notFound ? '找不到這張圖片' : detail.error ? '無法載入圖片資訊' : '載入中…'}
          </p>
          {media && (
            <p className="text-sm text-ink-muted">
              {formatDimensions(media.width, media.height)}
              {media.originalFilename !== media.title && `・${media.originalFilename}`}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {adjustable && !unavailable && (
            <button type="button" data-picker-action="adjust" onClick={onAdjust} className="btn btn-sm btn-outline">
              <Crop size={16} aria-hidden="true" />
              調整顯示
            </button>
          )}
          <button type="button" data-picker-action="replace" onClick={onReplace} className="btn btn-sm btn-outline">
            <Repeat size={16} aria-hidden="true" />
            更換圖片
          </button>
          <button type="button" onClick={onRemove} className="btn btn-sm btn-outline">
            <Trash2 size={16} aria-hidden="true" />
            移除圖片
          </button>
        </div>
      </div>

      {unavailable && (
        <p role="alert" className="flex items-start gap-2 border-l-2 border-vermilion bg-[#fbf0ee] px-3 py-2 text-[0.9375rem] text-ink-soft">
          <AlertTriangle size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-vermilion" />
          {notFound
            ? '這張圖片已不存在，請更換或移除。'
            : media?.trashedAt
              ? '這張圖片已移到回收桶，發布前請更換。'
              : '這張圖片尚未處理完成，發布前請確認或更換。'}
        </p>
      )}

      <div>
        <label htmlFor={altId} className="flex items-baseline gap-2 font-medium">
          替代文字
          <span className={`text-sm font-normal ${altRequired ? 'text-vermilion' : 'text-ink-muted'}`}>{altRequired ? '必填' : '此用途'}</span>
        </label>
        <p id={`${altId}-hint`} className="mt-1 text-[0.9375rem] text-ink-muted">
          簡短描述圖片內容，給看不到圖片的訪客；只影響這個位置，不會改到媒體庫的預設值。
        </p>
        <input
          id={altId}
          type="text"
          value={value.alt}
          maxLength={ALT_MAX}
          aria-describedby={altError ? `${altId}-error ${altId}-hint` : `${altId}-hint`}
          aria-invalid={altError ? true : undefined}
          aria-required={altRequired ? true : undefined}
          onKeyDown={preventEnterSubmit}
          onChange={(event) => onChange({ ...value, alt: event.target.value })}
          className="field mt-2"
        />
        {altError && (
          <p id={`${altId}-error`} className="mt-1.5 text-[0.9375rem] text-vermilion">
            {altError}
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          {media && media.defaultAlt !== '' && media.defaultAlt !== value.alt ? (
            <button
              type="button"
              onClick={() => onChange({ ...value, alt: media.defaultAlt })}
              className="text-sm text-vermilion underline-offset-4 hover:underline"
            >
              改用媒體庫預設：{media.defaultAlt}
            </button>
          ) : (
            <span />
          )}
          {/* 字數與內容圖片替代文字的後端上限相同算法（textLength，emoji 算 1 字） */}
          <span className="text-sm text-ink-muted tabular-nums">
            {textLength(value.alt)}／{ALT_MAX}
          </span>
        </div>
      </div>

      {adjustable && !notFound && (
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="font-medium">官網顯示</p>
            <p className="text-sm text-ink-muted tabular-nums">
              焦點 水平 {formatFocal(value.focalX)}・垂直 {formatFocal(value.focalY)}・放大 {formatZoom(value.zoom)}
            </p>
          </div>
          <CropPreviews src={previewSrc} focalX={value.focalX} focalY={value.focalY} zoom={value.zoom} primary={aspect} usage={previews} className="mt-2" />
        </div>
      )}
    </div>
  )
}
