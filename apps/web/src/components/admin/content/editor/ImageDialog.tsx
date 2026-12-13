import { useState } from 'react'
import FormField from '../../ui/FormField'
import ModalDialog from '../ui/ModalDialog'
import ContentMediaPicker from '../fields/ContentMediaPicker'
import type { ContentMediaRef } from '../model/media'
import { RICH_TEXT_LIMITS, type MediaImageAttrs } from '../../../../lib/rich-text-editor/allowlist'

interface Props {
  open: boolean
  /** 編輯既有圖片時的屬性；插入新圖片為 null */
  initial: MediaImageAttrs | null
  onSubmit: (attrs: MediaImageAttrs) => void
  onClose: () => void
}

/**
 * 長文內的媒體庫圖片：選圖、替代文字（必填）與說明（選填）。
 * 替代文字使用選圖元件裡跟著這張圖片的「替代文字」欄位（和內容表單的封面、神明照片等圖片欄位相同），
 * 只有這一份：選圖時帶入媒體庫的預設值，使用者看到並輸入的內容就是存下的內容。
 */
export default function ImageDialog({ open, initial, onSubmit, onClose }: Props) {
  return (
    <ModalDialog open={open} title={initial ? '編輯圖片' : '插入媒體庫圖片'} onClose={onClose} size="lg">
      {open && <ImageForm initial={initial} onSubmit={onSubmit} onClose={onClose} />}
    </ModalDialog>
  )
}

function ImageForm({ initial, onSubmit, onClose }: Omit<Props, 'open'>) {
  // 圖片與它的替代文字（media.alt）；長文圖片不裁切，焦點與放大固定為預設值、不會存進長文
  const [media, setMedia] = useState<ContentMediaRef | null>(
    initial ? { mediaId: initial.mediaId, alt: initial.alt, focalX: 0.5, focalY: 0.5, zoom: 1 } : null,
  )
  const [caption, setCaption] = useState(initial?.caption ?? '')
  const [errors, setErrors] = useState<{ media?: string; alt?: string; caption?: string }>({})
  const max = RICH_TEXT_LIMITS

  function submit() {
    const next: typeof errors = {}
    const alt = media?.alt.trim() ?? ''
    // 替代文字欄位在選圖後才出現：沒選照片時只提示選照片
    if (!media) next.media = '請選擇一張照片'
    else if (!alt) next.alt = '請填寫替代文字'
    else if ([...alt].length > max.maxAltLength) next.alt = `替代文字請在 ${max.maxAltLength} 字以內`
    if ([...caption.trim()].length > max.maxCaptionLength) next.caption = `說明請在 ${max.maxCaptionLength} 字以內`
    setErrors(next)
    if (!media || Object.keys(next).length) return
    onSubmit({ mediaId: media.mediaId, alt, ...(caption.trim() ? { caption: caption.trim() } : {}) })
  }

  return (
    <div className="flex flex-col gap-5">
      <ContentMediaPicker
        label="照片"
        required
        adjustable={false}
        value={media}
        error={errors.media}
        altRequired
        altError={errors.alt}
        onChange={(next) => {
          setMedia(next)
          // 選了照片、或替代文字已填寫時，清除對應的錯誤提示
          if ((errors.media && next) || (errors.alt && next?.alt.trim())) {
            setErrors((current) => ({
              ...current,
              media: next ? undefined : current.media,
              alt: next?.alt.trim() ? undefined : current.alt,
            }))
          }
        }}
      />
      <FormField label="圖片說明" error={errors.caption} description="顯示在照片下方。" count={{ value: [...caption].length, max: max.maxCaptionLength }}>
        {(control) => <input {...control} type="text" value={caption} onChange={(e) => setCaption(e.target.value)} className="field" />}
      </FormField>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} className="btn btn-outline btn-sm">
          取消
        </button>
        <button type="button" onClick={submit} className="btn btn-primary btn-sm">
          {initial ? '更新圖片' : '插入圖片'}
        </button>
      </div>
    </div>
  )
}
