import { describe, expect, it } from 'vitest'
import { hasRichTextContent, RICH_TEXT_LIMITS, richTextFromParagraphs, richTextToPlainText, validateRichText } from './rich-text'

const MEDIA_ID = '3f1c2b9e-8d7a-4c6b-9e5f-1a2b3c4d5e6f'

function doc(...content: unknown[]): unknown {
  return { type: 'doc', content }
}

function paragraph(text: string, marks?: unknown[]): unknown {
  return { type: 'paragraph', content: [marks === undefined ? { type: 'text', text } : { type: 'text', text, marks }] }
}

function errorsOf(value: unknown): string[] {
  const result = validateRichText(value)
  return result.ok ? [] : result.errors
}

describe('validateRichText：allowlist 節點', () => {
  it('接受所有允許的節點與 marks，並回報長文圖片', () => {
    const value = doc(
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '沿革' }] },
      { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: '小節' }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '粗體', marks: [{ type: 'bold' }, { type: 'italic' }] },
          { type: 'hardBreak' },
          { type: 'text', text: '連結', marks: [{ type: 'link', attrs: { href: '/services' } }] },
        ],
      },
      { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('一')] }] },
      { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [paragraph('二')] }] },
      { type: 'mediaImage', attrs: { mediaId: MEDIA_ID.toUpperCase(), alt: '宮內', caption: '圖說' } },
      { type: 'paragraph' },
    )
    const result = validateRichText(value)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.media).toEqual([{ mediaId: MEDIA_ID, alt: '宮內', path: 'content.5' }])
    // mediaId 正規化為小寫
    expect(result.doc.content[5]).toEqual({ type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '宮內', caption: '圖說' } })
  })

  it('拒絕未知節點（iframe、image、codeBlock、blockquote）', () => {
    for (const type of ['iframe', 'image', 'codeBlock', 'blockquote', 'horizontalRule']) {
      expect(errorsOf(doc({ type, content: [] })).join()).toContain(`不允許的區塊節點：${type}`)
    }
  })

  it('拒絕未知行內節點與 marks', () => {
    expect(errorsOf(doc({ type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'x' } }] })).join()).toContain('不允許的行內節點')
    expect(errorsOf(doc(paragraph('x', [{ type: 'underline' }]))).join()).toContain('不允許的格式：underline')
    expect(errorsOf(doc(paragraph('x', [{ type: 'textStyle', attrs: { color: 'red' } }]))).join()).toContain('不允許的格式')
  })

  it('拒絕不在 allowlist 的 attrs 與多餘屬性', () => {
    expect(errorsOf(doc({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [] })).length).toBeGreaterThan(0)
    expect(errorsOf(doc({ type: 'heading', attrs: { level: 1 }, content: [] })).join()).toContain('標題層級只能是 2 或 3')
    expect(errorsOf(doc({ type: 'heading', attrs: { level: 2, id: 'x' }, content: [] })).length).toBeGreaterThan(0)
    expect(errorsOf(doc({ type: 'orderedList', attrs: { start: 1, type: 'a' }, content: [{ type: 'listItem', content: [paragraph('x')] }] })).length).toBeGreaterThan(0)
    expect(errorsOf(doc(paragraph('x', [{ type: 'link', attrs: { href: 'https://a.tw', target: '_blank' } }]))).join()).toContain('不允許的屬性：target')
    expect(errorsOf(doc({ type: 'paragraph', content: [], html: '<b>x</b>' })).join()).toContain('不允許的屬性：html')
    expect(errorsOf({ type: 'doc', content: [], style: 'x' }).length).toBeGreaterThan(0)
  })

  it('接受空的 attrs 物件', () => {
    expect(validateRichText(doc({ type: 'paragraph', attrs: {}, content: [{ type: 'text', text: 'x' }] })).ok).toBe(true)
  })

  it('拒絕結構錯誤：非 doc、清單內非清單項目、空清單、空文字', () => {
    expect(errorsOf({ type: 'paragraph' }).join()).toContain('長文必須是 doc 節點')
    expect(errorsOf('<p>x</p>').length).toBeGreaterThan(0)
    expect(errorsOf(doc({ type: 'bulletList', content: [paragraph('x')] })).join()).toContain('清單內只能放清單項目')
    expect(errorsOf(doc({ type: 'bulletList', content: [] })).join()).toContain('清單至少要有一個項目')
    expect(errorsOf(doc({ type: 'paragraph', content: [{ type: 'text', text: '' }] })).join()).toContain('文字節點不可為空')
  })

  it('mediaImage 需要媒體庫 UUID，alt／caption 有上限', () => {
    expect(errorsOf(doc({ type: 'mediaImage', attrs: { mediaId: 'https://evil.example/x.png', alt: '' } })).join()).toContain('圖片必須從媒體庫選取')
    expect(errorsOf(doc({ type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: 'a'.repeat(201) } })).join()).toContain('替代文字')
    expect(errorsOf(doc({ type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '', caption: 'c'.repeat(201) } })).join()).toContain('圖片說明')
    expect(errorsOf(doc({ type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '', src: 'https://x' } })).length).toBeGreaterThan(0)
  })
})

describe('validateRichText：連結', () => {
  const linkDoc = (href: string): unknown => doc(paragraph('連結', [{ type: 'link', attrs: { href } }]))

  it.each([
    'https://lin.ee/abc',
    'http://example.com/x',
    'mailto:temple@example.com',
    'tel:+886965393245',
    '/services/buyun-jigai',
    '/events?tab=past#top',
  ])('接受 %s', (href) => {
    expect(validateRichText(linkDoc(href)).ok).toBe(true)
  })

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox(1)',
    '//evil.example/path',
    '/\\evil.example',
    'ftp://example.com/file',
    'services/relative',
    ' https://padded.example',
    'https://example.com/\nnext',
    'java\tscript:alert(1)',
    'https://',
    '',
  ])('拒絕危險或不合格的網址 %j', (href) => {
    expect(errorsOf(linkDoc(href)).join()).toContain('連結只接受')
  })

  it('拒絕過長的網址', () => {
    expect(validateRichText(linkDoc(`https://example.com/${'a'.repeat(2100)}`)).ok).toBe(false)
  })
})

describe('validateRichText：上限', () => {
  it('純文字超過 20,000 字被拒絕（中文以字數計）', () => {
    const ok = doc(paragraph('字'.repeat(RICH_TEXT_LIMITS.maxPlainTextLength)))
    expect(validateRichText(ok).ok).toBe(true)
    const tooLong = doc(paragraph('字'.repeat(RICH_TEXT_LIMITS.maxPlainTextLength + 1)))
    expect(errorsOf(tooLong).join()).toContain('長文文字超過 20,000 字')
  })

  it('JSON 超過 256 KiB 被拒絕', () => {
    const paragraphs = Array.from({ length: 300 }, () => paragraph('a'.repeat(1000)))
    expect(errorsOf(doc(...paragraphs)).join()).toContain('256 KiB')
  })

  it('深度超過 12 層被拒絕', () => {
    let node: unknown = paragraph('最內層')
    for (let index = 0; index < 8; index += 1) {
      node = { type: 'bulletList', content: [{ type: 'listItem', content: [node] }] }
    }
    expect(errorsOf(doc(node)).join()).toContain('巢狀層數超過 12 層')

    let shallow: unknown = paragraph('x')
    for (let index = 0; index < 4; index += 1) {
      shallow = { type: 'bulletList', content: [{ type: 'listItem', content: [shallow] }] }
    }
    expect(validateRichText(doc(shallow)).ok).toBe(true)
  })

  it('節點超過 5,000 個被拒絕', () => {
    const paragraphs = Array.from({ length: 2600 }, () => paragraph('x'))
    expect(errorsOf(doc(...paragraphs)).join()).toContain('長文節點超過 5,000 個')
  })

  it('錯誤訊息最多 10 則', () => {
    const bad = Array.from({ length: 30 }, () => ({ type: 'iframe' }))
    expect(errorsOf(doc(...bad))).toHaveLength(10)
  })
})

describe('輔助函式', () => {
  it('純文字與內容判斷', () => {
    const value = richTextFromParagraphs(['第一段', '', '第二段'])
    expect(richTextToPlainText(value)).toBe('第一段 第二段')
    expect(hasRichTextContent(value)).toBe(true)
    expect(hasRichTextContent(richTextFromParagraphs(['']))).toBe(false)
    expect(hasRichTextContent(null)).toBe(false)
    expect(hasRichTextContent({ type: 'doc', content: [{ type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '' } }] })).toBe(true)
  })
})
