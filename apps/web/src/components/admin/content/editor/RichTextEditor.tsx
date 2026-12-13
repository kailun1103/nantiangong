import { useEffect, useRef, useState } from 'react'
import { EditorContent, ReactNodeViewRenderer, useEditor } from '@tiptap/react'
import { MediaImage, createRichTextExtensions } from '../../../../lib/rich-text-editor/extensions'
import { headingsToParagraphs, normalizeRichTextDoc } from '../../../../lib/rich-text-editor/normalize'
import type { MediaImageAttrs, RichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import EditorToolbar from './EditorToolbar'
import ImageDialog from './ImageDialog'
import LinkDialog from './LinkDialog'
import MediaImageView from './MediaImageView'
import { MediaImageEditContext, type MediaImageEditRequest } from './mediaImageContext'

/*
 * Tiptap 長文編輯器（後台延遲載入，不進官網 bundle）。
 * 內容只在建立時讀入 initialValue；要換成伺服器版本時由外層以 key 重新掛載。
 * 每次變更輸出 allowlist 格式的 JSON（去掉 Tiptap 的預設屬性與文件最後的空段落，見 normalizeRichTextDoc）。
 */

const MediaImageWithView = MediaImage.extend({
  addNodeView() {
    return ReactNodeViewRenderer(MediaImageView)
  },
})

export interface RichTextEditorProps {
  id: string
  /** 欄位標籤的 id（aria-labelledby） */
  labelId: string
  label: string
  describedBy?: string
  invalid?: boolean
  initialValue: RichTextDoc
  onChange: (doc: RichTextDoc) => void
  readOnly?: boolean
  /** 允許插入媒體庫圖片（關閉時只隱藏插入按鈕；舊內容裡的圖片仍可編輯或移除） */
  allowImages?: boolean
  /** 提供大標題／小標題；關閉時舊內容的標題會轉成一般段落 */
  allowHeadings?: boolean
  /** 編輯器空白時的提示文字 */
  placeholder?: string
}

const CONTENT_CLASS = [
  'px-4 py-3 outline-none',
  '[&_p]:my-2 [&_h2]:mt-6 [&_h2]:mb-2 [&_h2]:font-serif [&_h2]:text-[1.375rem] [&_h2]:font-semibold [&_h2]:tracking-[0.06em]',
  '[&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:font-serif [&_h3]:text-[1.1875rem] [&_h3]:font-semibold [&_h3]:tracking-[0.05em]',
  '[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_li_p]:my-0.5',
  '[&_a]:text-vermilion [&_a]:underline [&_a]:underline-offset-4 [&_strong]:font-semibold',
  // Placeholder extension：文件空白時在第一個段落顯示提示文字
  '[&_.is-editor-empty]:before:pointer-events-none [&_.is-editor-empty]:before:float-left [&_.is-editor-empty]:before:h-0',
  '[&_.is-editor-empty]:before:text-ink-muted [&_.is-editor-empty]:before:content-[attr(data-placeholder)]',
].join(' ')

// 中文內容用不到英文文法檢查；Grammarly 等外掛的浮動圖示會蓋住編輯區右下角
const DISABLE_WRITING_ASSISTANTS = {
  'data-gramm': 'false',
  'data-gramm_editor': 'false',
  'data-enable-grammarly': 'false',
}

interface LinkState {
  initialHref: string
  needsText: boolean
}

interface ImageState {
  initial: MediaImageAttrs | null
  update?: (attrs: MediaImageAttrs) => void
}

export default function RichTextEditor({
  id,
  labelId,
  label,
  describedBy,
  invalid = false,
  initialValue,
  onChange,
  readOnly = false,
  allowImages = true,
  allowHeadings = true,
  placeholder,
}: RichTextEditorProps) {
  const [link, setLink] = useState<LinkState | null>(null)
  const [image, setImage] = useState<ImageState | null>(null)
  // 欄位設定與初始內容都只在掛載時讀一次（換內容時外層會以 key 重新掛載）
  const [extensions] = useState(() => createRichTextExtensions({ mediaImage: MediaImageWithView, headings: allowHeadings, placeholder }))
  const [content] = useState(() => (allowHeadings ? initialValue : headingsToParagraphs(initialValue)))
  /*
   * 最後一次交給表單的內容（整理後的 JSON）。整理後內容沒變時不通知表單，例如點進編輯區時 TrailingNode
   * 在清單、標題或圖片後補上結尾空段落（整理時會去掉）：只是點一下不算修改，不觸發自動儲存。
   */
  const [initialJson] = useState(() => JSON.stringify(normalizeRichTextDoc(initialValue)))
  const lastEmittedRef = useRef(initialJson)

  const editor = useEditor({
    extensions,
    content,
    editable: !readOnly,
    // 後台頁由瀏覽器渲染；SSR 時延後建立編輯器，避免 hydration 不一致
    immediatelyRender: false,
  })

  // 可及性屬性：標籤、說明、錯誤狀態
  useEffect(() => {
    if (!editor) return
    editor.setOptions({
      editorProps: {
        attributes: {
          id,
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-labelledby': labelId,
          ...(describedBy ? { 'aria-describedby': describedBy } : {}),
          ...(invalid ? { 'aria-invalid': 'true' } : {}),
          ...(readOnly ? { 'aria-readonly': 'true' } : {}),
          ...DISABLE_WRITING_ASSISTANTS,
          class: `${CONTENT_CLASS} ${allowHeadings ? 'min-h-64' : 'min-h-44'}`,
        },
        // 打字時游標接近視窗底部就先捲動，不讓手機版底部固定儲存列（約 60px）蓋住游標
        scrollThreshold: { top: 0, right: 0, bottom: 80, left: 0 },
        scrollMargin: { top: 5, right: 5, bottom: 88, left: 5 },
      },
    })
  }, [editor, id, labelId, describedBy, invalid, readOnly, allowHeadings])

  useEffect(() => {
    if (editor && editor.isEditable === readOnly) editor.setEditable(!readOnly)
  }, [editor, readOnly])

  useEffect(() => {
    if (!editor) return
    const handleUpdate = () => {
      const doc = normalizeRichTextDoc(editor.getJSON())
      const json = JSON.stringify(doc)
      if (json === lastEmittedRef.current) return
      lastEmittedRef.current = json
      onChange(doc)
    }
    editor.on('update', handleUpdate)
    return () => {
      editor.off('update', handleUpdate)
    }
  }, [editor, onChange])

  if (!editor) {
    return <div className={`${allowHeadings ? 'min-h-72' : 'min-h-56'} animate-pulse bg-paper-2 motion-reduce:animate-none`} aria-hidden="true" />
  }

  function openLinkDialog() {
    if (!editor) return
    const href = editor.getAttributes('link').href
    const initialHref = typeof href === 'string' ? href : ''
    setLink({ initialHref, needsText: editor.state.selection.empty && !initialHref })
  }

  function applyLink(href: string, text: string) {
    if (!editor) return
    if (link?.needsText) {
      editor.chain().focus().insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).run()
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    }
    setLink(null)
  }

  function removeLink() {
    editor?.chain().focus().extendMarkRange('link').unsetLink().run()
    setLink(null)
  }

  function submitImage(attrs: MediaImageAttrs) {
    if (!editor) return
    if (image?.update) image.update(attrs)
    else editor.chain().focus().insertMediaImage(attrs).run()
    setImage(null)
  }

  const requestImageEdit = (request: MediaImageEditRequest) => setImage({ initial: request.attrs, update: request.update })

  return (
    <MediaImageEditContext.Provider value={readOnly ? null : requestImageEdit}>
      <div
        className={`border bg-white focus-within:border-vermilion ${invalid ? 'border-vermilion' : 'border-line-strong'} ${readOnly ? 'bg-paper' : ''}`}
      >
        {!readOnly && (
          <EditorToolbar
            editor={editor}
            editorId={id}
            label={label}
            headings={allowHeadings}
            onLink={openLinkDialog}
            onImage={allowImages ? () => setImage({ initial: null }) : null}
          />
        )}
        <EditorContent editor={editor} />
      </div>
      <LinkDialog
        open={link !== null}
        initialHref={link?.initialHref ?? ''}
        needsText={link?.needsText ?? false}
        onApply={applyLink}
        onRemove={removeLink}
        onClose={() => setLink(null)}
      />
      {/* 不提供插入時仍要掛上：舊內容裡的圖片要能從「編輯圖片」開啟 */}
      <ImageDialog open={image !== null} initial={image?.initial ?? null} onSubmit={submitImage} onClose={() => setImage(null)} />
    </MediaImageEditContext.Provider>
  )
}
