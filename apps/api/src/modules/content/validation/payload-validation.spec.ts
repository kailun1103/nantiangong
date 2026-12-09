import { describe, expect, it } from 'vitest'
import { requiredFieldIssues } from '../content-publish-check'
import { collectEntryRefs, collectMediaRefs } from '../content-refs'
import { CONTENT_KINDS } from '../content-kinds'
import { isAllowedActionHref } from './links'
import { defaultPayload, jsonEquals, validatePayload } from './payload-validation'

const MEDIA_ID = '3f1c2b9e-8d7a-4c6b-9e5f-1a2b3c4d5e6f'
const ENTRY_ID = '6a0d8b8e-1111-4c6b-9e5f-1a2b3c4d5e6f'

function event(overrides: Record<string, unknown>): Record<string, unknown> {
  return { ...defaultPayload('EVENT'), title: '祈福法會', ...overrides }
}

function fieldErrorsOf(result: ReturnType<typeof validatePayload>): Record<string, unknown> {
  return result.ok ? {} : result.fieldErrors
}

describe('validatePayload', () => {
  it.each(CONTENT_KINDS)('%s 的預設 payload 是有效草稿', (kind) => {
    const result = validatePayload(kind, defaultPayload(kind))
    expect(result.ok).toBe(true)
  })

  it('kind 必須與路徑相同、不接受非物件', () => {
    expect(fieldErrorsOf(validatePayload('SERVICE', defaultPayload('EVENT')))).toHaveProperty('kind')
    expect(validatePayload('SERVICE', 'x').ok).toBe(false)
    expect(validatePayload('SERVICE', [defaultPayload('SERVICE')]).ok).toBe(false)
  })

  it('拒絕未宣告的欄位（含巢狀）', () => {
    expect(fieldErrorsOf(validatePayload('SERVICE', { ...defaultPayload('SERVICE'), html: '<script>' }))).toHaveProperty('html')
    const withExtraImageField = {
      ...defaultPayload('SERVICE'),
      image: { mediaId: MEDIA_ID, alt: '', focalX: 0.5, focalY: 0.5, src: 'https://evil.example' },
    }
    expect(fieldErrorsOf(validatePayload('SERVICE', withExtraImageField))).toHaveProperty('image')
  })

  it('缺少欄位視為錯誤', () => {
    const rest = defaultPayload('SERVICE')
    delete rest.tagline
    expect(fieldErrorsOf(validatePayload('SERVICE', rest))).toHaveProperty('tagline')
  })

  it('長度上限', () => {
    expect(fieldErrorsOf(validatePayload('EVENT', event({ title: 'a'.repeat(121) })))).toHaveProperty('title')
    expect(fieldErrorsOf(validatePayload('EVENT', event({ summary: 'a'.repeat(241) })))).toHaveProperty('summary')
    expect(fieldErrorsOf(validatePayload('SERVICE', { ...defaultPayload('SERVICE'), suitableFor: Array.from({ length: 21 }, () => 'x') }))).toHaveProperty('suitableFor')
  })

  it('活動日期必須是有效曆日、時間 HH:mm、結束晚於開始且需有開始', () => {
    expect(validatePayload('EVENT', event({ date: '2026-12-20', startTime: '09:00', endTime: '11:30' })).ok).toBe(true)
    expect(validatePayload('EVENT', event({ date: '2026-12-20' })).ok).toBe(true)
    expect(fieldErrorsOf(validatePayload('EVENT', event({ date: '2026-02-30' })))).toHaveProperty('date')
    expect(fieldErrorsOf(validatePayload('EVENT', event({ date: '2026/12/20' })))).toHaveProperty('date')
    expect(fieldErrorsOf(validatePayload('EVENT', event({ startTime: '24:00' })))).toHaveProperty('startTime')
    expect(fieldErrorsOf(validatePayload('EVENT', event({ startTime: null, endTime: '10:00' })))).toEqual({ endTime: ['填寫結束時間時必須有開始時間'] })
    expect(fieldErrorsOf(validatePayload('EVENT', event({ startTime: '10:00', endTime: '10:00' })))).toEqual({ endTime: ['結束時間必須晚於開始時間'] })
  })

  it('報名連結與首頁 CTA 只接受站內路徑、tel、https', () => {
    const link = (href: string): Record<string, unknown> => event({ registrationLink: { label: '報名', href } })
    expect(validatePayload('EVENT', link('https://lin.ee/x')).ok).toBe(true)
    expect(validatePayload('EVENT', link('tel:+886965393245')).ok).toBe(true)
    expect(validatePayload('EVENT', link('/appointment')).ok).toBe(true)
    for (const href of ['http://example.com', 'javascript:alert(1)', 'mailto:a@b.tw', '//evil.example', 'tel:abc']) {
      expect(fieldErrorsOf(validatePayload('EVENT', link(href)))).toHaveProperty('registrationLink')
    }
    const home = { ...defaultPayload('HOME'), primaryCta: { label: '預約', href: 'javascript:void(0)' } }
    expect(fieldErrorsOf(validatePayload('HOME', home))).toHaveProperty('primaryCta')
  })

  it('首頁區塊必須六種各一次', () => {
    const sections = [{ type: 'hero', visible: true }, { type: 'hero', visible: false }]
    expect(fieldErrorsOf(validatePayload('HOME', { ...defaultPayload('HOME'), sections }))).toHaveProperty('sections')
  })

  it('網站資訊的電話與 LINE 格式', () => {
    const base = defaultPayload('SITE_SETTINGS')
    expect(validatePayload('SITE_SETTINGS', { ...base, phoneTel: '+886965393245', lineUrl: 'https://lin.ee/x' }).ok).toBe(true)
    expect(fieldErrorsOf(validatePayload('SITE_SETTINGS', { ...base, phoneTel: '0965-393-245' }))).toHaveProperty('phoneTel')
    expect(fieldErrorsOf(validatePayload('SITE_SETTINGS', { ...base, lineUrl: 'http://lin.ee/x' }))).toHaveProperty('lineUrl')
    expect(fieldErrorsOf(validatePayload('SITE_SETTINGS', { ...base, bookingWindow: { startOffsetDays: 15, days: 30 } }))).toHaveProperty('bookingWindow')
    expect(fieldErrorsOf(validatePayload('SITE_SETTINGS', { ...base, bookingWindow: { startOffsetDays: 1, days: 181 } }))).toHaveProperty('bookingWindow')
  })

  it('長文欄位經 allowlist 驗證並正規化', () => {
    const bad = { ...defaultPayload('SERVICE'), intro: { type: 'doc', content: [{ type: 'iframe' }] } }
    expect(fieldErrorsOf(validatePayload('SERVICE', bad))).toHaveProperty('intro')
    const good = {
      ...defaultPayload('SERVICE'),
      intro: { type: 'doc', content: [{ type: 'mediaImage', attrs: { mediaId: MEDIA_ID.toUpperCase(), alt: '' } }] },
    }
    const result = validatePayload('SERVICE', good)
    expect(result.ok).toBe(true)
    if (result.ok && result.payload.kind === 'SERVICE') {
      expect(result.payload.intro).toEqual({ type: 'doc', content: [{ type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: '' } }] })
    }
  })

  it('圖片焦點必須在 0..1', () => {
    const image = { mediaId: MEDIA_ID, alt: '', focalX: 1.5, focalY: 0.5 }
    expect(fieldErrorsOf(validatePayload('PRIEST', { ...defaultPayload('PRIEST'), image }))).toHaveProperty('image')
  })
})

describe('引用與發布必填', () => {
  it('收集媒體與內容引用（含長文圖片）', () => {
    const result = validatePayload('HOME', {
      ...defaultPayload('HOME'),
      heroImage: { mediaId: MEDIA_ID, alt: '', focalX: 0.5, focalY: 0.5 },
      intro: { type: 'doc', content: [{ type: 'paragraph' }, { type: 'mediaImage', attrs: { mediaId: MEDIA_ID, alt: 'x' } }] },
      featuredPriestIds: [ENTRY_ID],
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(collectMediaRefs(result.payload)).toEqual([
      { fieldPath: 'heroImage', mediaId: MEDIA_ID },
      { fieldPath: 'intro.content.1', mediaId: MEDIA_ID },
    ])
    expect(collectEntryRefs(result.payload)).toEqual([{ fieldPath: 'featuredPriestIds.0', targetEntryId: ENTRY_ID, targetKind: 'PRIEST' }])
  })

  it('活動發布必填：標題、日期、地點、摘要、說明、slug', () => {
    const result = validatePayload('EVENT', defaultPayload('EVENT'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const paths = requiredFieldIssues(result.payload, null, true).map((issue) => issue.path)
    expect(paths).toEqual(['slug', 'title', 'date', 'location', 'summary', 'description'])
  })

  it('jsonEquals 不受鍵順序影響', () => {
    expect(jsonEquals({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(true)
    expect(jsonEquals({ a: 1 }, { a: 2 })).toBe(false)
  })
})

describe('isAllowedActionHref', () => {
  it.each(['/appointment', 'tel:+886965393245', 'tel:0965-393-245', 'https://lin.ee/4RnJgLD'])('接受 %s', (href) => {
    expect(isAllowedActionHref(href)).toBe(true)
  })

  it.each(['http://x.tw', '//x.tw', '/\\x.tw', 'https://user:pw@x.tw', 'javascript:alert(1)', 'mailto:a@b.tw', 'tel:', ' /x', '/a b'])('拒絕 %j', (href) => {
    expect(isAllowedActionHref(href)).toBe(false)
  })
})
