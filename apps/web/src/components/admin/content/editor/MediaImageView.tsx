import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { ImageOff, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { isMediaId, mediaPreviewUrl } from '../../../../lib/rich-text-editor/allowlist'
import { useMediaImageEdit } from './mediaImageContext'

function attrString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** 編輯器內的媒體庫圖片：顯示衍生圖預覽、替代文字與說明，可編輯或移除 */
export default function MediaImageView({ node, selected, updateAttributes, deleteNode, editor }: ReactNodeViewProps) {
  const requestEdit = useMediaImageEdit()
  const mediaId = attrString(node.attrs.mediaId)
  const alt = attrString(node.attrs.alt)
  const caption = attrString(node.attrs.caption)
  const [failedId, setFailedId] = useState<string | null>(null)
  const editable = editor.isEditable

  return (
    <NodeViewWrapper
      as="figure"
      data-drag-handle=""
      className={`my-5 border bg-white p-3 ${selected ? 'border-vermilion ring-2 ring-vermilion/30' : 'border-line'}`}
    >
      {isMediaId(mediaId) && failedId !== mediaId ? (
        <img
          src={mediaPreviewUrl(mediaId)}
          alt={alt}
          loading="lazy"
          draggable={false}
          onError={() => setFailedId(mediaId)}
          className="mx-auto max-h-[28rem] w-auto max-w-full object-contain"
        />
      ) : (
        <div className="flex min-h-32 flex-col items-center justify-center gap-2 bg-paper-2 text-ink-muted">
          <ImageOff size={24} aria-hidden="true" />
          <span>圖片無法載入（可能仍在處理或已移除）</span>
        </div>
      )}
      <figcaption className="mt-2 text-[0.9375rem]">
        <span className={alt ? 'text-ink-soft' : 'text-vermilion'}>替代文字：{alt || '尚未填寫'}</span>
        {caption && <span className="mt-0.5 block text-ink-muted">說明：{caption}</span>}
      </figcaption>
      {editable && (
        <div className="mt-2 flex flex-wrap gap-2" contentEditable={false}>
          <button
            type="button"
            onClick={() =>
              requestEdit?.({
                attrs: { mediaId, alt, caption },
                update: (next) => updateAttributes({ mediaId: next.mediaId, alt: next.alt, caption: next.caption || null }),
              })
            }
            className="btn btn-outline btn-sm"
          >
            <Pencil size={16} aria-hidden="true" />
            編輯圖片
          </button>
          <button type="button" onClick={deleteNode} className="btn btn-outline btn-sm">
            <Trash2 size={16} aria-hidden="true" />
            移除圖片
          </button>
        </div>
      )}
    </NodeViewWrapper>
  )
}
