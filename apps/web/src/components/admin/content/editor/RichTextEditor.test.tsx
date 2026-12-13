// @vitest-environment happy-dom
import type { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import type { RichTextBlock, RichTextDoc } from '../../../../lib/rich-text-editor/allowlist'
import RichTextEditor from './RichTextEditor'

/*
 * 長文編輯器輸出給表單（自動儲存）的內容：
 * - Tiptap 的 TrailingNode 在最後一個區塊是清單、標題或圖片時，會在編輯器裡補一個空段落讓游標能往下寫；
 *   編輯器裡保留它，但存進草稿的內容不含這個結尾空段落（官網才不會多一行空白）；
 * - 只是點進編輯區（游標移動）而補上結尾空段落時，內容沒有改變，不通知表單，不會觸發自動儲存。
 * 工具列、貼上、圖片等實際操作在 E2E（tests/e2e/specs/rich-text-editor.spec.ts）。
 */

afterEach(cleanup)

const intro: RichTextBlock = { type: 'paragraph', content: [{ type: 'text', text: '準備事項：' }] }
const list: RichTextBlock = {
  type: 'bulletList',
  content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '香' }] }] }],
}
const LIST_ENDING: RichTextDoc = { type: 'doc', content: [intro, list] }

async function renderEditor(initialValue: RichTextDoc) {
  const onChange = vi.fn<(doc: RichTextDoc) => void>()
  const { container } = render(<RichTextEditor id="rte" labelId="rte-label" label="活動說明" initialValue={initialValue} onChange={onChange} />)
  // immediatelyRender: false，編輯器在掛載後才建立
  const dom = await waitFor(() => {
    const element = container.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror')
    if (!element?.editor) throw new Error('編輯器尚未建立')
    return element
  })
  return { editor: dom.editor as Editor, onChange }
}

describe('RichTextEditor 輸出的內容', () => {
  it('最後是清單時：點進編輯區後編輯器補上結尾空段落（方便往下寫），但內容沒變，不通知表單', async () => {
    const { editor, onChange } = await renderEditor(LIST_ENDING)

    act(() => {
      editor.commands.setTextSelection(1)
    })
    expect(editor.getJSON().content?.at(-1)).toEqual({ type: 'paragraph' })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('在結尾空段落打字時存進內容；刪掉那些字後，存的內容不含結尾空段落', async () => {
    const { editor, onChange } = await renderEditor(LIST_ENDING)

    act(() => {
      editor.commands.setTextSelection(1)
    })
    const end = editor.state.doc.content.size - 1
    act(() => {
      editor.chain().setTextSelection(end).insertContent('敬請參加').run()
    })
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'doc',
      content: [intro, list, { type: 'paragraph', content: [{ type: 'text', text: '敬請參加' }] }],
    })

    act(() => {
      editor.commands.deleteRange({ from: end, to: end + '敬請參加'.length })
    })
    expect(editor.getJSON().content?.at(-1)).toEqual({ type: 'paragraph' })
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith(LIST_ENDING)
  })

  it('作者刻意留在中間的空行照常存下', async () => {
    const { editor, onChange } = await renderEditor({ type: 'doc', content: [intro] })

    act(() => {
      editor.chain().setTextSelection(editor.state.doc.content.size - 1).splitBlock().splitBlock().insertContent('敬請參加').run()
    })
    expect(onChange).toHaveBeenLastCalledWith({
      type: 'doc',
      content: [intro, { type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: '敬請參加' }] }],
    })
  })
})
