import { describe, expect, it } from 'vitest'
import { describeHrefProblem, isAllowedHref } from './allowlist'
import { headingsToParagraphs, normalizeRichTextDoc, richTextIssues, richTextStats, richTextToPlainText } from './normalize'

const MEDIA_ID = '3f2b8c1e-7a4d-4e2b-9c1a-0d5e6f7a8b9c'

describe('isAllowedHref', () => {
  it.each(['https://example.com', 'http://example.com/a?b=1', 'mailto:a@example.com', 'tel:+886965393245', '/services', '/'])(
    '接受 %s',
    (href) => expect(isAllowedHref(href)).toBe(true),
  )

  it.each([
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,hi',
    '//evil.example',
    '/\\evil.example',
    'services',
    'https://',
    'mailto:',
    'https://exa\tmple.com',
    ' https://example.com',
    'ftp://example.com',
    '',
  ])('拒絕 %j', (href) => expect(isAllowedHref(href)).toBe(false))

  it('錯誤說明依情況提示', () => {
    expect(describeHrefProblem('')).toBe('請輸入連結網址')
    expect(describeHrefProblem('//x')).toContain('站內路徑')
    expect(describeHrefProblem('javascript:x')).toContain('https://')
    expect(describeHrefProblem('https://example.com')).toBeNull()
  })
})

describe('normalizeRichTextDoc', () => {
  it('去掉 Tiptap 預設屬性，只留 allowlist 屬性', () => {
    const doc = normalizeRichTextDoc({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2, textAlign: 'left' }, content: [{ type: 'text', text: '標題' }] },
        {
          type: 'paragraph',
          attrs: { textAlign: null },
          content: [
            {
              type: 'text',
              text: '連結',
              marks: [
                { type: 'bold' },
                { type: 'link', attrs: { href: 'https://example.com', target: '_blank', rel: 'noopener', class: null } },
              ],
            },
            { type: 'hardBreak' },
            { type: 'text', text: '第二行', marks: [{ type: 'underline' }] },
          ],
        },
        { type: 'orderedList', attrs: { start: 1, type: null }, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        { type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: ' 正殿 ', caption: '' } },
      ],
    })
    expect(doc).toEqual({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '標題' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '連結', marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com' } }] },
            { type: 'hardBreak' },
            { type: 'text', text: '第二行' },
          ],
        },
        { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        { type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '正殿' } },
      ],
    })
  })

  it('不允許的連結改為純文字、未知節點保留文字、無效圖片移除', () => {
    const doc = normalizeRichTextDoc({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '危險', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] },
        { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: '引言' }] }] },
        { type: 'codeBlock', content: [{ type: 'text', text: 'code' }] },
        { type: 'mediaImage', attrs: { mediaId: 'not-a-uuid', alt: 'x' } },
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'H1' }] },
      ],
    })
    expect(doc.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: '危險' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '引言' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'code' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'H1' }] },
    ])
  })

  it('不是文件時回傳空白文件', () => {
    expect(normalizeRichTextDoc(null)).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
    expect(normalizeRichTextDoc({ type: 'doc', content: [] })).toEqual({ type: 'doc', content: [{ type: 'paragraph' }] })
  })
})

describe('richTextStats／richTextIssues', () => {
  it('計算字數、圖片並提示缺少替代文字', () => {
    const doc = normalizeRichTextDoc({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '南天宮' }] },
        { type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '' } },
      ],
    })
    const stats = richTextStats(doc)
    expect(stats.textLength).toBe(3)
    expect(stats.imageCount).toBe(1)
    expect(richTextIssues(doc, stats).map((issue) => issue.code)).toEqual(['IMAGE_ALT_MISSING'])
  })

  it('超過 20,000 字時提示', () => {
    const doc = normalizeRichTextDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '字'.repeat(20_001) }] }] })
    expect(richTextIssues(doc).map((issue) => issue.code)).toContain('TEXT_TOO_LONG')
  })
})

describe('richTextToPlainText', () => {
  it('標題、清單與圖片轉成可比對的文字', () => {
    const doc = normalizeRichTextDoc({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '準備' }] },
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '香' }] }] },
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '金紙' }] }] },
          ],
        },
        { type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '正殿', caption: '2026' } },
      ],
    })
    expect(richTextToPlainText(doc)).toBe('### 準備\n• 香\n• 金紙\n［圖片：正殿／2026］')
  })
})

describe('headingsToParagraphs', () => {
  it('標題（含清單內）改成段落，文字與格式保留，其他區塊不變', () => {
    const doc = normalizeRichTextDoc({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '師承', marks: [{ type: 'bold' }] }] },
        { type: 'heading', attrs: { level: 3 } },
        {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph' }, { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '入道' }] }] }],
        },
        { type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '道長' } },
      ],
    })
    expect(headingsToParagraphs(doc).content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: '師承', marks: [{ type: 'bold' }] }] },
      { type: 'paragraph' },
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [{ type: 'paragraph' }, { type: 'paragraph', content: [{ type: 'text', text: '入道' }] }] }],
      },
      { type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '道長' } },
    ])
  })
})
