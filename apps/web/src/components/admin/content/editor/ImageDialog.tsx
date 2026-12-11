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

/** 長文內的媒體庫圖片：選圖、替代文字（必填）與說明（選填） */
export default function ImageDialog({ open, initial, onSubmit, onClose }: Props) {
  return (
    <ModalDialog open={open} title={initial ? '編輯圖片' : '插入媒體庫圖片'} onClose={onClose} size="lg">
      {open && <ImageForm initial={initial} onSubmit={onSubmit} onClose={onClose} />}
    </ModalDialog>
  )
}

function ImageForm({ initial, onSubmit, onClose }: Omit<Props, 'open'>) {
  const [media, setMedia] = useState<ContentMediaRef | null>(
    initial ? { mediaId: initial.mediaId, alt: initial.alt, focalX: 0.5, focalY: 0.5, zoom: 1 } : null,
  )
  const [alt, setAlt] = useState(initial?.alt ?? '')
  const [caption, setCaption] = useState(initial?.caption ?? '')
  const [errors, setErrors] = useState<{ media?: string; alt?: string; caption?: string }>({})
  const max = RICH_TEXT_LIMITS

  function submit() {
    const next: typeof errors = {}
    if (!media) next.media = '請選擇一張照片'
    if (!alt.trim()) next.alt = '請填寫替代文字'
    else if ([...alt.trim()].length > max.maxAltLength) next.alt = `替代文字請在 ${max.maxAltLength} 字以內`
    if ([...caption.trim()].length > max.maxCaptionLength) next.caption = `說明請在 ${max.maxCaptionLength} 字以內`
    setErrors(next)
    if (!media || Object.keys(next).length) return
    onSubmit({ mediaId: media.mediaId, alt: alt.trim(), ...(caption.trim() ? { caption: caption.trim() } : {}) })
  }

  return (
    <div className="flex flex-col gap-5">
      <ContentMediaPicker
        label="照片"
        required
        adjustable={false}
        value={media}
        error={errors.media}
        onChange={(next) => {
          setMedia(next)
          // 換圖時若尚未自行填寫替代文字，帶入媒體庫的預設替代文字
          if (next && !alt.trim()) setAlt(next.alt)
          if (errors.media) setErrors((current) => ({ ...current, media: undefined }))
        }}
      />
      <FormField
        label="替代文字"
        required
        error={errors.alt}
        description="簡短描述照片內容，供讀屏軟體與圖片無法顯示時使用。"
        count={{ value: [...alt].length, max: max.maxAltLength }}
      >
        {(control) => <input {...control} type="text" value={alt} onChange={(e) => setAlt(e.target.value)} className="field" />}
      </FormField>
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
