import { useId, useState, type ReactNode } from 'react'
import MediaPicker, { type UsagePreview } from '../../media/MediaPicker'
import { mediaPreviewUrl } from '../../../../lib/rich-text-editor/allowlist'
import { CONTENT_LIMITS } from '../model/limits'
import { clampMediaAlt, type ContentMediaRef, type MediaAspect } from '../model/media'

interface Props {
  label: string
  required?: boolean
  description?: ReactNode
  error?: string
  value: ContentMediaRef | null
  onChange: (next: ContentMediaRef | null) => void
  aspect?: MediaAspect
  /** 此用途在官網的實際裁切比例（見 USAGE_PREVIEWS）；有傳入時裁切預覽只顯示這些框 */
  previews?: readonly UsagePreview[]
  /** 唯讀（例如已封存）：只顯示目前的圖片，不能更換、移除或調整焦點 */
  readOnly?: boolean
  /** 是否可調整焦點與放大（長文內的圖片不裁切，設為 false） */
  adjustable?: boolean
  /** 選圖後的「替代文字」欄位必填（長文內的圖片）；見 MediaPicker */
  altRequired?: boolean
  /** 替代文字欄位的錯誤訊息；見 MediaPicker */
  altError?: string
}

/**
 * 內容表單的選圖欄位：外框、必填／選填、說明與錯誤訊息；選圖本身使用媒體庫的 MediaPicker
 * （搜尋、上傳、預覽、用途替代文字、焦點與放大）。
 * 選圖時帶入的媒體庫預設替代文字若超過內容上限（舊資料可能較長），先截斷並提示，避免草稿存檔失敗。
 */
export default function ContentMediaPicker({
  label,
  required = false,
  description,
  error,
  value,
  onChange,
  aspect,
  previews,
  readOnly = false,
  adjustable = true,
  altRequired = false,
  altError,
}: Props) {
  const id = useId()
  // 替代文字被截斷的圖片（換圖或移除後不再提示）
  const [truncatedFor, setTruncatedFor] = useState<string | null>(null)

  function handleChange(next: ContentMediaRef | null) {
    const clamped = next ? clampMediaAlt(next) : null
    if (clamped && clamped.alt !== next?.alt) setTruncatedFor(clamped.mediaId)
    else if (!clamped || clamped.mediaId !== truncatedFor) setTruncatedFor(null)
    onChange(clamped)
  }

  return (
    <fieldset
      aria-describedby={[description ? `${id}-description` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined}
      aria-invalid={error ? true : undefined}
      tabIndex={error ? -1 : undefined}
      className="min-w-0"
    >
      <legend className="flex items-baseline gap-2 font-medium">
        {label}
        <span className={`text-sm font-normal ${required ? 'text-vermilion' : 'text-ink-muted'}`}>{required ? '必填' : '選填'}</span>
      </legend>
      {description && (
        <p id={`${id}-description`} className="mt-1 text-[0.9375rem] text-ink-muted">
          {description}
        </p>
      )}
      <div className="mt-2">
        {readOnly ? (
          <ReadOnlyMedia value={value} />
        ) : (
          <MediaPicker
            value={value}
            onChange={handleChange}
            aspect={aspect}
            previews={previews}
            adjustable={adjustable}
            altRequired={altRequired}
            altError={altError}
          />
        )}
      </div>
      {!readOnly && value !== null && value.mediaId === truncatedFor && (
        <p role="status" className="mt-1.5 border-l-2 border-[#b07a1c] bg-[#fbf3e2] px-3 py-2 text-[0.9375rem] text-ink-soft">
          媒體庫的預設替代文字超過 {CONTENT_LIMITS.imageAlt} 字，已截斷為前 {CONTENT_LIMITS.imageAlt} 字，請確認或改寫。
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[0.9375rem] text-vermilion">
          {error}
        </p>
      )}
    </fieldset>
  )
}

/** 唯讀時的圖片摘要 */
function ReadOnlyMedia({ value }: { value: ContentMediaRef | null }) {
  if (!value) return <p className="text-ink-muted">未選擇圖片</p>
  return (
    <figure className="flex flex-wrap items-start gap-3">
      <img src={mediaPreviewUrl(value.mediaId, 'w400')} alt="" className="h-24 w-32 border border-line object-cover" />
      <figcaption className="min-w-0 flex-1 text-[0.9375rem]">
        <span className="text-ink-muted">替代文字：</span>
        {value.alt || '（未填）'}
      </figcaption>
    </figure>
  )
}
