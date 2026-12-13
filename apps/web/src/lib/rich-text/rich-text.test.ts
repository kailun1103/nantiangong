import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import RichText from './RichText'
import { toSafeLink } from './links'
import { hasRichTextContent, parseRichText, richTextToPlainText } from './parse'

/* 公開長文 renderer：只輸出 allowlist 節點，拒絕未知節點與危險連結 */

const MEDIA_ID = '0b9a6f0e-3c1d-4d5e-9f00-1234567890ab'

function render(doc: unknown): string {
  return renderToStaticMarkup(createElement(RichText, { doc }))
}

function doc(...content: unknown[]) {
  return { type: 'doc', content }
}

function paragraph(...content: unknown[]) {
  return { type: 'paragraph', content }
}

function text(value: string, marks?: unknown[]) {
  return marks ? { type: 'text', text: value, marks } : { type: 'text', text: value }
}

function linked(value: string, href: unknown) {
  return text(value, [{ type: 'link', attrs: { href } }])
}

describe('允許的節點', () => {
  it('段落、標題、清單、粗體、斜體、換行輸出成對應元素', () => {
    const html = render(
      doc(
        { type: 'heading', attrs: { level: 2 }, content: [text('法會說明')] },
        paragraph(text('第一行', [{ type: 'bold' }]), { type: 'hardBreak' }, text('第二行', [{ type: 'italic' }])),
        { type: 'heading', attrs: { level: 3 }, content: [text('準備事項')] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('香'))] }] },
        { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [paragraph(text('報到'))] }] },
      ),
    )
    expect(html).toContain('<h2')
    expect(html).toContain('法會說明</span></h2>')
    expect(html).toContain('<strong class="font-semibold text-ink">第一行</strong>')
    expect(html).toContain('<br/>')
    expect(html).toContain('<em>第二行</em>')
    expect(html).toContain('<h3')
    expect(html).toMatch(/<ul[^>]*><li[^>]*><p><span>香<\/span><\/p><\/li><\/ul>/)
    expect(html).toMatch(/<ol start="3"/)
  })

  it('mediaImage 使用 w960 衍生圖並輸出 alt 與說明', () => {
    const html = render(doc({ type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '大殿', caption: '本宮大殿' } }))
    expect(html).toContain(`src="/media/${MEDIA_ID}/w960"`)
    expect(html).toContain('alt="大殿"')
    expect(html).toContain('<figcaption')
    expect(html).toContain('本宮大殿')
  })

  it('外層加上 wrap-anywhere：長串數字或網址會斷行，手機版不會把欄位撐得比螢幕寬', () => {
    const html = render(doc(paragraph(text('123123123123123121231231212312231231223321212123'))))
    expect(html).toMatch(/^<div class="[^"]*\bwrap-anywhere\b[^"]*">/)
  })
})

describe('空段落', () => {
  // React 把 &nbsp; 輸出成 U+00A0 字元
  const spacer = '<p aria-hidden="true">\u00a0</p>'
  const list = { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('香'))] }] }

  it('作者刻意留在中間的空行保留行距', () => {
    const html = render(doc(paragraph(text('第一段')), paragraph(), paragraph(text('第二段'))))
    expect(html.split(spacer)).toHaveLength(2)
    expect(html).toContain(`第一段</span></p>${spacer}<p><span>第二段`)
  })

  it('文件最後的空段落（舊資料裡編輯器自動補的）不輸出，最後一段是清單或圖片時不多一行空白', () => {
    const listEnding = render(doc(paragraph(text('準備事項：')), list, paragraph(), { type: 'paragraph', content: [] }))
    expect(listEnding).not.toContain(spacer)
    expect(listEnding).toMatch(/<\/ul><\/div>$/)

    const imageEnding = render(doc(paragraph(text('現場照片：')), paragraph(), { type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '大殿' } }, paragraph()))
    // 中間的空行保留、結尾的不輸出
    expect(imageEnding.split(spacer)).toHaveLength(2)
    expect(imageEnding).toMatch(/<\/figure><\/div>$/)
  })

  it('整份只有空段落時不輸出任何內容', () => {
    expect(render(doc(paragraph(), paragraph()))).toBe('')
  })
})

describe('拒絕未知內容', () => {
  it('未知節點與其子節點都不輸出', () => {
    const html = render(
      doc(
        paragraph(text('保留')),
        { type: 'iframe', attrs: { src: 'https://evil.example' }, content: [paragraph(text('藏在 iframe 裡'))] },
        { type: 'script', content: [text('alert(1)')] },
        { type: 'codeBlock', content: [text('code')] },
        { type: 'blockquote', content: [paragraph(text('引用'))] },
        { type: 'heading', attrs: { level: 1 }, content: [text('不允許的 h1')] },
        { type: 'image', attrs: { src: 'javascript:alert(1)' } },
      ),
    )
    expect(html).toContain('保留')
    for (const forbidden of ['iframe', '藏在 iframe 裡', 'script', 'alert', 'code', '引用', '不允許的 h1', '<h1', '<img']) {
      expect(html).not.toContain(forbidden)
    }
  })

  it('未知 mark 與多餘 attrs 不輸出（不會產生 style、class、事件屬性）', () => {
    const html = render(
      doc({
        type: 'paragraph',
        attrs: { style: 'color:red', class: 'x', onclick: 'alert(1)' },
        content: [text('文字', [{ type: 'textStyle', attrs: { color: 'red' } }, { type: 'code' }])],
      }),
    )
    expect(html).toBe('<div class="space-y-4 leading-relaxed wrap-anywhere text-ink-soft"><p><span>文字</span></p></div>')
  })

  it('不是 doc 的輸入不輸出任何內容', () => {
    expect(render(null)).toBe('')
    expect(render('<script>alert(1)</script>')).toBe('')
    expect(render({ type: 'paragraph', content: [text('x')] })).toBe('')
    expect(render(doc())).toBe('')
  })

  it('mediaImage 的 mediaId 必須是 UUID，避免組出其他路徑', () => {
    const html = render(doc({ type: 'mediaImage', attrs: { mediaId: '../../api/v1/admin', alt: 'x' } }))
    expect(html).toBe('')
  })

  it('文字內容一律跳脫，不會變成 HTML', () => {
    const html = render(doc(paragraph(text('<img src=x onerror=alert(1)>'))))
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).not.toContain('<img')
  })

  it('超過深度上限的巢狀清單不再輸出', () => {
    let node: unknown = paragraph(text('最深處'))
    for (let i = 0; i < 20; i += 1) node = { type: 'bulletList', content: [{ type: 'listItem', content: [node] }] }
    const html = render(doc(node))
    expect(html).not.toContain('最深處')
  })
})

describe('連結檢查', () => {
  it('危險連結只保留文字，不輸出 <a>', () => {
    const dangerous = [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      ' javascript:alert(1)',
      'java\tscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      '//evil.example/path',
      '/\\evil.example',
      '/\t/evil.example',
      'file:///etc/passwd',
      'ftp://example.com',
      'relative/path',
      'https://',
      42,
      null,
    ]
    for (const href of dangerous) {
      const html = render(doc(paragraph(linked('點我', href))))
      expect(html, String(href)).not.toContain('<a')
      expect(html).toContain('點我')
    }
  })

  it('外部連結開新視窗並加 rel="noopener noreferrer"，連結內有給螢幕閱讀器的提示', () => {
    const html = render(doc(paragraph(linked('官方 LINE', 'https://lin.ee/example'))))
    expect(html).toContain('href="https://lin.ee/example"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toMatch(/官方 LINE<span class="sr-only">（另開新視窗）<\/span><\/a>/)
  })

  it('站內路徑、mailto、tel 允許且不開新視窗', () => {
    for (const href of ['/services/mingpan', '/contact#map', 'mailto:temple@example.com', 'tel:+886965393245']) {
      const html = render(doc(paragraph(linked('連結', href))))
      expect(html).toContain(`href="${href}"`)
      expect(html).not.toContain('target=')
      expect(html).not.toContain('另開新視窗')
    }
  })

  it('toSafeLink 分辨外部與站內', () => {
    expect(toSafeLink('http://example.com')).toEqual({ href: 'http://example.com', external: true })
    expect(toSafeLink('/about')).toEqual({ href: '/about', external: false })
    expect(toSafeLink('tel:0965393245')).toEqual({ href: 'tel:0965393245', external: false })
    expect(toSafeLink('javascript:void(0)')).toBeNull()
  })
})

describe('衍生文字', () => {
  it('richTextToPlainText 取出純文字（meta description 用）', () => {
    const value = doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('標題')] },
      paragraph(text('第一段'), { type: 'hardBreak' }, text('接續')),
      { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('項目'))] }] },
      { type: 'iframe', content: [text('不該出現')] },
    )
    expect(richTextToPlainText(value)).toBe('標題 第一段 接續 項目')
  })

  it('hasRichTextContent 忽略空白段落', () => {
    expect(hasRichTextContent(doc(paragraph(), paragraph(text('   '))))).toBe(false)
    expect(hasRichTextContent(doc(paragraph(text('有字'))))).toBe(true)
    expect(hasRichTextContent(doc({ type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '' } }))).toBe(true)
    expect(parseRichText(undefined)).toEqual([])
  })
})
