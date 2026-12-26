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

  it('種類與排序不算內容修改（排序由「發布排序」管理）', () => {
    expect(diffPayloads({ kind: 'SERVICE', sortOrder: 1, title: '補運' }, { kind: 'SERVICE', sortOrder: 5, title: '補運' }, labels)).toEqual([])
  })

  it('頂端列配色顯示名稱，不顯示代碼', () => {
    const theme = (preset: string, customColor = '') => ({ headerTheme: { preset, customColor } })
    expect(diffPayloads(theme('PAPER'), theme('CUSTOM', '#1f4d3a'))).toEqual([
      { path: 'headerTheme.preset', label: 'headerTheme.preset', before: '米白', after: '自訂' },
      { path: 'headerTheme.customColor', label: 'headerTheme.customColor', before: EMPTY_TEXT, after: '#1f4d3a' },
    ])
  })

  it('項目格子的位置顯示名稱，不顯示代碼', () => {
    expect(diffPayloads({ offerings: { placement: 'TOP' } }, { offerings: { placement: 'BOTTOM' } })).toEqual([
      { path: 'offerings.placement', label: 'offerings.placement', before: '頁面上方', after: '頁面下方' },
    ])
  })

  it('圖片清單逐張比對；清單被清空時顯示為空白', () => {
    const photo = (mediaId: string, alt: string) => ({ mediaId, alt, focalX: 0.5, focalY: 0.5 })
    expect(
      diffPayloads(
        { gallery: [photo('aaaaaaaa-1', '正殿'), photo('bbbbbbbb-2', '香爐')], items: [{ name: '甲' }] },
        { gallery: [photo('aaaaaaaa-1', '正殿'), photo('cccccccc-3', '牌樓')], items: [] },
      ),
    ).toEqual([
      { path: 'gallery.1', label: 'gallery.1', before: '照片 bbbbbbbb（香爐，焦點 50%／50%）', after: '照片 cccccccc（牌樓，焦點 50%／50%）' },
      { path: 'items.0.name', label: 'items.0.name', before: '甲', after: EMPTY_TEXT },
    ])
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

  it('中間插入與結尾刪除', () => {
    expect(diffLines('a\nb\nc', 'a\nx\nb')).toEqual([
      { type: 'same', text: 'a' },
      { type: 'added', text: 'x' },
      { type: 'same', text: 'b' },
      { type: 'removed', text: 'c' },
    ])
  })

  it('內容非常長時改為整段比較，避免畫面卡住', () => {
    const before = Array.from({ length: 2001 }, (_, i) => `舊 ${i}`).join('\n')
    const after = Array.from({ length: 2001 }, (_, i) => `新 ${i}`).join('\n')
    const changes = diffLines(before, after)
    expect(changes).toHaveLength(4002)
    expect(changes[0]).toEqual({ type: 'removed', text: '舊 0' })
    expect(changes[2001]).toEqual({ type: 'added', text: '新 0' })
  })
})

describe('payloadToClipboardText', () => {
  it('以欄位名稱分段', () => {
    expect(payloadToClipboardText({ title: '法會' }, labels)).toBe('【標題】\n法會')
  })
})
