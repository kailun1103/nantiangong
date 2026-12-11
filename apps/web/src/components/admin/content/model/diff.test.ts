import { describe, expect, it } from 'vitest'
import { EMPTY_TEXT, diffLines, diffPayloads, flattenPayload, payloadToClipboardText } from './diff'

const labels = { title: '標題', suitableFor: '適用情況', body: '內文', cover: '封面', 'blocks.*.visible': '區塊顯示', 'seo.title': 'SEO 標題' }

describe('flattenPayload', () => {
  it('長文、圖片、清單與巢狀物件轉成可讀文字', () => {
    const fields = flattenPayload(
      {
        title: '中元法會',
        suitableFor: ['新居', '開業'],
        body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '內容' }] }] },
        cover: { mediaId: '3f2b8c1e-7a4d-4e2b-9c1a-0d5e6f7a8b9c', alt: '正殿', focalX: 0.5, focalY: 0.25 },
        ogImage: { mediaId: '3f2b8c1e-7a4d-4e2b-9c1a-0d5e6f7a8b9c', alt: '', focalX: 0.5, focalY: 0.5, zoom: 1.5 },
        blocks: [{ visible: true }, { visible: false }],
        seo: { title: '' },
      },
      labels,
    )
    expect(fields).toEqual([
      { path: 'title', label: '標題', text: '中元法會' },
      { path: 'suitableFor', label: '適用情況', text: '• 新居\n• 開業' },
      { path: 'body', label: '內文', text: '內容' },
      { path: 'cover', label: '封面', text: '照片 3f2b8c1e（正殿，焦點 50%／25%）' },
      { path: 'ogImage', label: 'ogImage', text: '照片 3f2b8c1e（未填替代文字，焦點 50%／50%，放大 1.5 倍）' },
      { path: 'blocks.0.visible', label: '區塊顯示（第 1 項）', text: '是' },
      { path: 'blocks.1.visible', label: '區塊顯示（第 2 項）', text: '否' },
      { path: 'seo.title', label: 'SEO 標題', text: EMPTY_TEXT },
    ])
  })
})

describe('diffPayloads', () => {
  it('只列出有差異的欄位，含被移除的欄位', () => {
    const diffs = diffPayloads({ title: '舊', fee: '500 元', tags: ['a'] }, { title: '新', tags: ['a'] }, labels)
    expect(diffs).toEqual([
      { path: 'title', label: '標題', before: '舊', after: '新' },
      { path: 'fee', label: 'fee', before: '500 元', after: EMPTY_TEXT },
    ])
  })

  it('公開版本不存在時，所有已填欄位都是新增', () => {
    expect(diffPayloads(null, { title: '新' }, labels)).toEqual([{ path: 'title', label: '標題', before: EMPTY_TEXT, after: '新' }])
  })
})

describe('diffLines', () => {
  it('標示新增、刪除與相同的行', () => {
    expect(diffLines('a\nb\nc', 'a\nc\nd')).toEqual([
      { type: 'same', text: 'a' },
      { type: 'removed', text: 'b' },
      { type: 'same', text: 'c' },
      { type: 'added', text: 'd' },
    ])
  })
})

describe('payloadToClipboardText', () => {
  it('以欄位名稱分段', () => {
    expect(payloadToClipboardText({ title: '法會' }, labels)).toBe('【標題】\n法會')
  })
})
