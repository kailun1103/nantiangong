import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { Bold, Heading2, Heading3, ImagePlus, Italic, Link, List, ListOrdered, Pilcrow, Redo2, Undo2, Unlink } from 'lucide-react'

interface Props {
  editor: Editor
  /** 編輯區的 id（aria-controls） */
  editorId: string
  label: string
  /** 提供段落／大標題／小標題切換（欄位不允許標題時為 false） */
  headings: boolean
  onLink: () => void
  onImage: (() => void) | null
}

interface ToolButton {
  key: string
  label: string
  /** 鍵盤快捷鍵說明 */
  shortcut?: string
  icon: ReactNode
  /** 切換型按鈕的狀態（aria-pressed）；一般動作為 undefined */
  pressed?: boolean
  disabled?: boolean
  run: () => void
  /** 在此按鈕前加分隔線 */
  separated?: boolean
}

/**
 * 長文格式工具列（WAI-ARIA toolbar）：
 * Tab 只停在工具列一次，左右方向鍵、Home、End 在按鈕間移動；切換型按鈕以 aria-pressed 標示狀態。
 */
export default function EditorToolbar({ editor, editorId, label, headings, onLink, onImage }: Props) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      paragraph: headings && e.isActive('paragraph'),
      h2: headings && e.isActive('heading', { level: 2 }),
      h3: headings && e.isActive('heading', { level: 3 }),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      bulletList: e.isActive('bulletList'),
      orderedList: e.isActive('orderedList'),
      link: e.isActive('link'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      editable: e.isEditable,
    }),
  })
  const [activeIndex, setActiveIndex] = useState(0)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const chain = () => editor.chain().focus()

  const buttons: ToolButton[] = [
    ...(headings
      ? [
          { key: 'paragraph', label: '內文段落', icon: <Pilcrow size={18} />, pressed: state.paragraph, run: () => chain().setParagraph().run() },
          { key: 'h2', label: '大標題（H2）', icon: <Heading2 size={18} />, pressed: state.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
          { key: 'h3', label: '小標題（H3）', icon: <Heading3 size={18} />, pressed: state.h3, run: () => chain().toggleHeading({ level: 3 }).run() },
        ]
      : []),
    { key: 'bold', label: '粗體', shortcut: 'Ctrl+B', icon: <Bold size={18} />, pressed: state.bold, separated: true, run: () => chain().toggleBold().run() },
    { key: 'italic', label: '斜體', shortcut: 'Ctrl+I', icon: <Italic size={18} />, pressed: state.italic, run: () => chain().toggleItalic().run() },
    { key: 'bullet', label: '項目清單', icon: <List size={18} />, pressed: state.bulletList, separated: true, run: () => chain().toggleBulletList().run() },
    { key: 'ordered', label: '編號清單', icon: <ListOrdered size={18} />, pressed: state.orderedList, run: () => chain().toggleOrderedList().run() },
    { key: 'link', label: state.link ? '編輯連結' : '加入連結', icon: <Link size={18} />, separated: true, run: onLink },
    {
      key: 'unlink',
      label: '移除連結',
      icon: <Unlink size={18} />,
      disabled: !state.link,
      run: () => chain().extendMarkRange('link').unsetLink().run(),
    },
    ...(onImage ? [{ key: 'image', label: '插入媒體庫圖片', icon: <ImagePlus size={18} />, run: onImage }] : []),
    { key: 'undo', label: '復原', shortcut: 'Ctrl+Z', icon: <Undo2 size={18} />, disabled: !state.canUndo, separated: true, run: () => chain().undo().run() },
    { key: 'redo', label: '重做', shortcut: 'Ctrl+Shift+Z', icon: <Redo2 size={18} />, disabled: !state.canRedo, run: () => chain().redo().run() },
  ]

  const focusable = buttons.map((button, index) => ({ button, index })).filter(({ button }) => !button.disabled && state.editable)
  // 目前的 tab 停駐點：若原本那顆被停用，改用第一顆可用的按鈕
  const tabIndexTarget = focusable.some(({ index }) => index === activeIndex) ? activeIndex : (focusable[0]?.index ?? -1)

  function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || !focusable.length) return
    e.preventDefault()
    const position = Math.max(
      0,
      focusable.findIndex(({ index }) => index === tabIndexTarget),
    )
    let next = position
    if (e.key === 'ArrowRight') next = (position + 1) % focusable.length
    else if (e.key === 'ArrowLeft') next = (position - 1 + focusable.length) % focusable.length
    else if (e.key === 'Home') next = 0
    else next = focusable.length - 1
    const target = focusable[next].index
    setActiveIndex(target)
    toolbarRef.current?.querySelector<HTMLButtonElement>(`[data-tool-index="${target}"]`)?.focus()
  }

  // 捲動長文時工具列黏在可視範圍頂端：手機與平板（lg 以下）貼在後台頂列（sticky、高 3.5rem）下方，不被頂列蓋住；桌面沒有頂列
  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label={`${label}格式工具列`}
      aria-controls={editorId}
      onKeyDown={moveFocus}
      className="sticky top-14 z-10 flex flex-wrap items-center gap-1 border-b border-line bg-paper-2/95 px-2 py-1.5 backdrop-blur lg:top-0"
    >
      {buttons.map((button, index) => (
        <span key={button.key} className="contents">
          {button.separated && index > 0 && <span aria-hidden="true" className="mx-1 h-6 w-px bg-line-strong" />}
          <button
            type="button"
            data-tool-index={index}
            tabIndex={index === tabIndexTarget ? 0 : -1}
            aria-pressed={button.pressed}
            aria-keyshortcuts={button.shortcut?.replace(/Ctrl/g, 'Control')}
            disabled={button.disabled || !state.editable}
            title={button.shortcut ? `${button.label}（${button.shortcut}）` : button.label}
            onFocus={() => setActiveIndex(index)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={button.run}
            className={`inline-flex size-10 items-center justify-center rounded-[2px] border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              button.pressed ? 'border-vermilion bg-white text-vermilion' : 'border-transparent text-ink-soft hover:border-line-strong hover:bg-white hover:text-ink'
            }`}
          >
            <span aria-hidden="true">{button.icon}</span>
            <span className="sr-only">{button.label}</span>
          </button>
        </span>
      ))}
    </div>
  )
}
