import { describe, expect, it } from 'vitest'
import { richTextToPlainText } from '../rich-text/parse'
import { priestBioExcerpt, splitPriestBio } from './priestBio'

/* 道長經歷：第一段整段粗體當開場句、最後一段「——」開頭當署名，其餘留在內文，任何文字都不能漏掉 */

const text = (value: string, bold = false) => ({ type: 'text', text: value, ...(bold ? { marks: [{ type: 'bold' }] } : {}) })
const p = (...content: unknown[]) => ({ type: 'paragraph', content })
const doc = (...content: unknown[]) => ({ type: 'doc', content })

describe('splitPriestBio', () => {
  it('取出開場句與署名，內文只留中間的段落', () => {
    const bio = splitPriestBio(doc(p(text('測試開場，測試一句話。', true)), p(text('第一段。')), p(text('第二段。')), p(text('—— 測試道長'))))
    expect(bio.lead).toBe('測試開場，測試一句話。')
    expect(bio.signature).toBe('測試道長')
    expect(richTextToPlainText(bio.body)).toBe('第一段。 第二段。')
  })

  it('略過頭尾的空段落，中間作者留的空行照常保留', () => {
    const bio = splitPriestBio(doc(p(), p(text('開場。', true)), p(text('甲')), p(), p(text('乙')), p(text('——丙')), p()))
    expect(bio.lead).toBe('開場。')
    expect(bio.signature).toBe('丙')
    expect((bio.body as { content: unknown[] }).content).toHaveLength(3)
  })

  it.each([
    ['第一段不是粗體', p(text('一般段落。'))],
    ['只有部分粗體', p(text('粗體', true), text('一般'))],
    ['粗體段落太長', p(text('長'.repeat(41), true))],
    ['第一個區塊是清單', { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('項目', true))] }] }],
  ])('%s：不當開場句，留在內文', (_, first) => {
    const source = doc(first, p(text('後面的段落。')))
    const bio = splitPriestBio(source)
    expect(bio.lead).toBeNull()
    expect(richTextToPlainText(bio.body)).toBe(richTextToPlainText(source))
  })

  it('以破折號開頭的長段落不是署名，留在內文', () => {
    const source = doc(p(text('甲')), p(text(`——${'長'.repeat(21)}`)))
    const bio = splitPriestBio(source)
    expect(bio.signature).toBeNull()
    expect(richTextToPlainText(bio.body)).toBe(richTextToPlainText(source))
  })

  it.each([null, undefined, '文字', doc(), doc(p())])('沒有內容（%j）時全部回傳 null', (value) => {
    expect(splitPriestBio(value)).toEqual({ lead: null, body: null, signature: null })
  })
})

describe('priestBioExcerpt', () => {
  it('超過 120 字時截斷並加上刪節號', () => {
    expect(priestBioExcerpt(doc(p(text('短'))))).toBe('短')
    expect(priestBioExcerpt(doc(p(text('長'.repeat(121)))))).toBe(`${'長'.repeat(120)}…`)
    expect(priestBioExcerpt(null)).toBe('')
  })
})
