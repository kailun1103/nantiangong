import { describe, expect, it } from 'vitest'
import { requiredFieldIssues } from '../content-publish-check'
import { collectEntryRefs, collectMediaRefs } from '../content-refs'
import { CONTENT_KINDS } from '../content-kinds'
import { isAllowedActionHref } from './links'
import { defaultPayload, jsonEquals, readPayload, validatePayload } from './payload-validation'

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

  it('圖片放大倍率可省略（舊資料）；有填時必須在 1..3', () => {
    const base = { mediaId: MEDIA_ID, alt: '', focalX: 0.5, focalY: 0.5 }
    expect(validatePayload('PRIEST', { ...defaultPayload('PRIEST'), image: base }).ok).toBe(true)
    const zoomed = validatePayload('PRIEST', { ...defaultPayload('PRIEST'), image: { ...base, zoom: 2.5 } })
    expect(zoomed.ok).toBe(true)
    if (zoomed.ok && zoomed.payload.kind === 'PRIEST') expect(zoomed.payload.image?.zoom).toBe(2.5)
    for (const zoom of [0.5, 3.5, Number.NaN, '2']) {
      expect(fieldErrorsOf(validatePayload('PRIEST', { ...defaultPayload('PRIEST'), image: { ...base, zoom } }))).toHaveProperty('image')
    }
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

  it('網站資訊的 Instagram 帳號：https 網址、說明長度、最多 4 個；草稿可留空網址，發布時要求填寫', () => {
    const base = defaultPayload('SITE_SETTINGS')
    const withAccounts = (instagramAccounts: unknown): Record<string, unknown> => ({ ...base, instagramAccounts })
    const two = [
      { label: '南天宮', url: 'https://www.instagram.com/nantiangong/' },
      { label: '', url: 'https://www.instagram.com/heguang/' },
    ]
    const ok = validatePayload('SITE_SETTINGS', withAccounts(two))
    expect(ok.ok).toBe(true)
    if (ok.ok && ok.payload.kind === 'SITE_SETTINGS') expect(ok.payload.instagramAccounts).toEqual(two)

    const errorKeys = (value: unknown): string[] => Object.keys(fieldErrorsOf(validatePayload('SITE_SETTINGS', withAccounts(value))))
    expect(errorKeys([{ label: '', url: 'http://instagram.com/x' }]).some((key) => key.startsWith('instagramAccounts'))).toBe(true)
    expect(errorKeys([{ label: '說'.repeat(21), url: '' }]).some((key) => key.startsWith('instagramAccounts'))).toBe(true)
    expect(errorKeys(Array.from({ length: 5 }, () => ({ label: '', url: '' }))).some((key) => key.startsWith('instagramAccounts'))).toBe(true)
    expect(errorKeys([{ label: '', url: '', extra: 1 }]).some((key) => key.startsWith('instagramAccounts'))).toBe(true)
    expect(errorKeys(['https://www.instagram.com/x/']).some((key) => key.startsWith('instagramAccounts'))).toBe(true)

    const draft = validatePayload('SITE_SETTINGS', withAccounts([{ label: '禾光道室', url: '' }]))
    expect(draft.ok).toBe(true)
    if (!draft.ok) return
    expect(requiredFieldIssues(draft.payload, null, false).map((issue) => issue.path)).toContain('instagramAccounts.0.url')
  })

  it('網站資訊的 Facebook 帳號：https 網址、說明長度、最多 4 個；草稿可留空網址，發布時要求填寫', () => {
    const base = defaultPayload('SITE_SETTINGS')
    const withAccounts = (facebookAccounts: unknown): Record<string, unknown> => ({ ...base, facebookAccounts })
    const two = [
      { label: '南天宮', url: 'https://www.facebook.com/nantiangong/' },
      { label: '', url: 'https://www.facebook.com/profile.php?id=100064000000000' },
    ]
    const ok = validatePayload('SITE_SETTINGS', withAccounts(two))
    expect(ok.ok).toBe(true)
    if (ok.ok && ok.payload.kind === 'SITE_SETTINGS') expect(ok.payload.facebookAccounts).toEqual(two)

    const errorKeys = (value: unknown): string[] => Object.keys(fieldErrorsOf(validatePayload('SITE_SETTINGS', withAccounts(value))))
    expect(errorKeys([{ label: '', url: 'http://facebook.com/x' }]).some((key) => key.startsWith('facebookAccounts'))).toBe(true)
    expect(errorKeys([{ label: '說'.repeat(21), url: '' }]).some((key) => key.startsWith('facebookAccounts'))).toBe(true)
    expect(errorKeys(Array.from({ length: 5 }, () => ({ label: '', url: '' }))).some((key) => key.startsWith('facebookAccounts'))).toBe(true)
    expect(errorKeys([{ label: '', url: '', extra: 1 }]).some((key) => key.startsWith('facebookAccounts'))).toBe(true)
    expect(errorKeys(['https://www.facebook.com/x/']).some((key) => key.startsWith('facebookAccounts'))).toBe(true)

    const draft = validatePayload('SITE_SETTINGS', withAccounts([{ label: '禾光道室', url: '' }]))
    expect(draft.ok).toBe(true)
    if (!draft.ok) return
    expect(requiredFieldIssues(draft.payload, null, false).map((issue) => issue.path)).toContain('facebookAccounts.0.url')
  })

  it('之前保存、沒有 instagramAccounts 或 facebookAccounts 的網站資訊視為沒有帳號', () => {
    const legacy = defaultPayload('SITE_SETTINGS')
    delete legacy.instagramAccounts
    delete legacy.facebookAccounts
    expect(readPayload('SITE_SETTINGS', legacy)).toMatchObject({ instagramAccounts: [], facebookAccounts: [] })
    const result = validatePayload('SITE_SETTINGS', legacy)
    expect(result.ok).toBe(true)
    if (result.ok && result.payload.kind === 'SITE_SETTINGS') {
      expect(result.payload.instagramAccounts).toEqual([])
      expect(result.payload.facebookAccounts).toEqual([])
    }

    // 只有 Instagram 的版本（Facebook 加入前保存的）也一樣
    const instagramOnly: Record<string, unknown> = { ...defaultPayload('SITE_SETTINGS'), instagramAccounts: [{ label: '', url: 'https://www.instagram.com/x/' }] }
    delete instagramOnly.facebookAccounts
    expect(readPayload('SITE_SETTINGS', instagramOnly)).toMatchObject({
      instagramAccounts: [{ label: '', url: 'https://www.instagram.com/x/' }],
      facebookAccounts: [],
    })
  })

  it('頂端列配色：四組預設或自訂；自訂底色只接受 #rrggbb 小寫，草稿可先不選', () => {
    const base = defaultPayload('SITE_SETTINGS')
    const theme = (headerTheme: unknown) => validatePayload('SITE_SETTINGS', { ...base, headerTheme })
    expect(base.headerTheme).toEqual({ preset: 'PAPER', customColor: '' })
    for (const preset of ['PAPER', 'SAND', 'INK', 'VERMILION', 'CUSTOM']) expect(theme({ preset, customColor: '' }).ok).toBe(true)
    expect(theme({ preset: 'CUSTOM', customColor: '#3a2f2a' }).ok).toBe(true)
    // 換回預設時保留自訂色碼，之後可以再切回自訂
    expect(theme({ preset: 'INK', customColor: '#3a2f2a' }).ok).toBe(true)
    for (const customColor of ['#3A2F2A', '3a2f2a', '#fff', '#3a2f2a0', 'red', ' #3a2f2a']) {
      expect(fieldErrorsOf(theme({ preset: 'CUSTOM', customColor })), customColor).toEqual({ headerTheme: { customColor: [expect.any(String)] } })
    }
    expect(fieldErrorsOf(theme({ preset: 'GOLD', customColor: '' }))).toEqual({ headerTheme: { preset: [expect.any(String)] } })
    expect(fieldErrorsOf(theme({ preset: 'PAPER', customColor: '', css: 'x' }))).toHaveProperty(['headerTheme', 'css'])
    expect(fieldErrorsOf(theme(null))).toHaveProperty('headerTheme')
  })

  it('之前保存、沒有頂端列配色的網站資訊視為米白', () => {
    const legacy = defaultPayload('SITE_SETTINGS')
    delete legacy.headerTheme
    expect(readPayload('SITE_SETTINGS', legacy)).toMatchObject({ headerTheme: { preset: 'PAPER', customColor: '' } })
    const result = validatePayload('SITE_SETTINGS', legacy)
    expect(result.ok && result.payload.kind === 'SITE_SETTINGS' && result.payload.headerTheme).toEqual({ preset: 'PAPER', customColor: '' })
  })

  it('服務項目頁橫幅：照片可不選、文字可空白且有上限；之前保存的版本沒有這個欄位時視為空白', () => {
    const base = defaultPayload('SITE_SETTINGS')
    const banner = (servicesBanner: unknown) => validatePayload('SITE_SETTINGS', { ...base, servicesBanner })
    const image = { mediaId: '0b8a6f0e-3f63-4c0e-9a57-0a4f8f0f1c11', alt: '神像', focalX: 0.5, focalY: 0.1, zoom: 1 }
    expect(base.servicesBanner).toEqual({ image: null, text: '' })
    expect(banner({ image, text: '字'.repeat(200) }).ok).toBe(true)
    expect(fieldErrorsOf(banner({ image, text: '字'.repeat(201) }))).toEqual({ servicesBanner: { text: [expect.any(String)] } })
    expect(fieldErrorsOf(banner({ image: { ...image, mediaId: 'x' }, text: '' }))).toHaveProperty(['servicesBanner', 'image'])
    expect(fieldErrorsOf(banner(null))).toHaveProperty('servicesBanner')
    const legacy = defaultPayload('SITE_SETTINGS')
    delete legacy.servicesBanner
    expect(readPayload('SITE_SETTINGS', legacy)).toMatchObject({ servicesBanner: { image: null, text: '' } })
    expect(validatePayload('SITE_SETTINGS', legacy).ok).toBe(true)
  })

  it('服務的節日與日期表：可為 null；日期要存在且不重複，數量與欄位有上限', () => {
    const base = defaultPayload('SERVICE')
    const group = { name: '麒麟日', audience: '主旺男', summary: '補文昌工作運', description: '', dates: ['2027-02-25', '2027-03-25'] }
    const schedule = (groups: unknown, extra: Record<string, unknown> = {}) =>
      validatePayload('SERVICE', { ...base, schedule: { title: '丁未年 十個吉日', note: '', groups, annualSignup: '', ...extra } })
    expect(base.schedule).toBeNull()
    expect(schedule([group]).ok).toBe(true)
    expect(schedule([]).ok).toBe(true)
    expect(schedule(Array.from({ length: 4 }, () => group)).ok).toBe(true)
    expect(fieldErrorsOf(schedule(Array.from({ length: 5 }, () => group)))).toHaveProperty(['schedule', 'groups'])
    for (const dates of [['2027-02-30'], ['2/25'], ['2027-02-25', '2027-02-25'], '2027-02-25']) {
      expect(fieldErrorsOf(schedule([{ ...group, dates }])), JSON.stringify(dates)).toHaveProperty(['schedule', 'groups', '0', 'dates'])
    }
    expect(fieldErrorsOf(schedule([group], { color: 'red' }))).toHaveProperty(['schedule', 'color'])
  })

  it('服務的項目格子：可為 null；位置只有兩種，格數、欄位與照片格式有限制', () => {
    const base = defaultPayload('SERVICE')
    const box = { name: '造庫法事', description: '', when: '', fee: '', image: { mediaId: MEDIA_ID, alt: '', focalX: 0.5, focalY: 0.5, zoom: 1 } }
    const offerings = (items: unknown, extra: Record<string, unknown> = {}) =>
      validatePayload('SERVICE', { ...base, offerings: { title: '', placement: 'TOP', items, ...extra } })
    expect(base.offerings).toBeNull()
    expect(offerings([box, { ...box, name: '', image: null }]).ok).toBe(true)
    expect(offerings(Array.from({ length: 12 }, () => box)).ok).toBe(true)
    expect(fieldErrorsOf(offerings(Array.from({ length: 13 }, () => box)))).toHaveProperty(['offerings', 'items'])
    expect(fieldErrorsOf(offerings([], { placement: 'LEFT' }))).toHaveProperty(['offerings', 'placement'])
    expect(fieldErrorsOf(offerings([{ ...box, name: '字'.repeat(41) }]))).toHaveProperty(['offerings', 'items', '0', 'name'])
    expect(fieldErrorsOf(offerings([{ ...box, image: 'photo.jpg' }]))).toHaveProperty(['offerings', 'items', '0', 'image'])
    expect(fieldErrorsOf(offerings([{ ...box, price: 100 }]))).toHaveProperty(['offerings', 'items', '0', 'price'])
  })

  it('之前保存、沒有日期表與項目格子欄位的服務視為沒有', () => {
    const legacy = defaultPayload('SERVICE')
    delete legacy.schedule
    delete legacy.offerings
    expect(readPayload('SERVICE', legacy)).toMatchObject({ schedule: null, offerings: null })
    const result = validatePayload('SERVICE', legacy)
    expect(result.ok && result.payload.kind === 'SERVICE' && result.payload.schedule).toBeNull()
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
