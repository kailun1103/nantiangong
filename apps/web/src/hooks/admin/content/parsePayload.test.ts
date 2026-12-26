import { describe, expect, it } from 'vitest'
import { InvalidResponseError } from '../../../lib/api/errors'
import { parsePayload } from './parsePayload'

describe('parsePayload', () => {
  it('草稿缺少的欄位補上空值，表單永遠拿到完整形狀', () => {
    const payload = parsePayload('EVENT', { kind: 'EVENT', title: '中元普度' })
    expect(payload).toMatchObject({
      kind: 'EVENT',
      title: '中元普度',
      date: null,
      location: '',
      description: null,
      registrationLink: null,
      cover: null,
      isDemo: false,
      seo: { title: '', description: '', ogImage: null },
    })
  })

  it('種類不符視為契約錯誤', () => {
    expect(() => parsePayload('SERVICE', { kind: 'EVENT' })).toThrow(InvalidResponseError)
    expect(() => parsePayload('SERVICE', null)).toThrow(InvalidResponseError)
  })

  it('長文經 allowlist 正規化，去掉不允許的屬性與節點', () => {
    const payload = parsePayload('PRIEST', {
      kind: 'PRIEST',
      bio: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { textAlign: 'left' },
            content: [{ type: 'text', text: '連結', marks: [{ type: 'link', attrs: { href: 'https://example.com', target: '_blank' } }] }],
          },
          { type: 'codeBlock', content: [{ type: 'text', text: '程式碼' }] },
        ],
      },
    })
    expect(JSON.stringify(payload.bio)).not.toContain('target')
    expect(JSON.stringify(payload.bio)).not.toContain('textAlign')
    expect(JSON.stringify(payload.bio)).not.toContain('codeBlock')
    expect(JSON.stringify(payload.bio)).toContain('https://example.com')
  })

  it('首頁區塊保留順序、去重，缺少的區塊補在最後並隱藏', () => {
    const payload = parsePayload('HOME', {
      kind: 'HOME',
      sections: [
        { type: 'contact', visible: true },
        { type: 'hero', visible: true },
        { type: 'hero', visible: false },
        { type: 'unknown', visible: true },
      ],
    })
    expect(payload.sections.map((section) => section.type)).toEqual(['contact', 'hero', 'intro', 'services', 'events', 'priest'])
    expect(payload.sections.slice(0, 2).every((section) => section.visible)).toBe(true)
    expect(payload.sections.slice(2).some((section) => section.visible)).toBe(false)
  })

  it('圖片焦點限制在 0–1，缺少 mediaId 的圖片視為未選', () => {
    const payload = parsePayload('DEITY', { kind: 'DEITY', image: { mediaId: 'abc', alt: '神像', focalX: 2, focalY: -1 }, category: 'X' })
    expect(payload.image).toEqual({ mediaId: 'abc', alt: '神像', focalX: 1, focalY: 0, zoom: 1 })
    expect(payload.category).toBe('MAIN')
    expect(parsePayload('DEITY', { kind: 'DEITY', image: { alt: '沒有 id' } }).image).toBeNull()
  })

  it('圖片放大倍率：舊資料沒有時為 1，超出範圍時夾在 1–3', () => {
    const image = (zoom: unknown) => parsePayload('PRIEST', { kind: 'PRIEST', image: { mediaId: 'abc', alt: '', focalX: 0.5, focalY: 0.5, zoom } }).image?.zoom
    expect(image(undefined)).toBe(1)
    expect(image(1.75)).toBe(1.75)
    expect(image(0.2)).toBe(1)
    expect(image(10)).toBe(3)
    expect(image('2')).toBe(1)
  })

  it('網站設定：地址、SEO、社群帳號與預約窗口補齊；格式不符的社群帳號略過', () => {
    const payload = parsePayload('SITE_SETTINGS', {
      kind: 'SITE_SETTINGS',
      phoneTel: '+886965393245',
      instagramAccounts: [{ label: '官方', url: 'https://instagram.com/nantiangong' }, 'bad', { url: 3 }],
      address: { line1: '台北市大同區', floor: '2F' },
      seo: { siteTitle: '南天宮' },
      bookingWindow: { startOffsetDays: 1, days: '60' },
    })
    expect(payload).toMatchObject({
      phoneDisplay: '',
      phoneTel: '+886965393245',
      lineUrl: '',
      instagramAccounts: [
        { label: '官方', url: 'https://instagram.com/nantiangong' },
        { label: '', url: '' },
      ],
      facebookAccounts: [],
      address: { line1: '台北市大同區', line2: '', floor: '2F' },
      seo: { siteTitle: '南天宮', description: '', ogImage: null },
      privacyNotice: null,
      bookingWindow: { startOffsetDays: 1, days: 0 },
      headerTheme: { preset: 'PAPER', customColor: '' },
    })
  })

  it('網站設定的頂端列配色：舊資料或不認得的配色視為米白；合格色碼轉小寫，其他文字原樣保留', () => {
    const theme = (headerTheme: unknown) => parsePayload('SITE_SETTINGS', { kind: 'SITE_SETTINGS', headerTheme }).headerTheme
    expect(theme(undefined)).toEqual({ preset: 'PAPER', customColor: '' })
    expect(theme(null)).toEqual({ preset: 'PAPER', customColor: '' })
    expect(theme({ preset: 'INK', customColor: '' })).toEqual({ preset: 'INK', customColor: '' })
    expect(theme({ preset: 'GOLD', customColor: '#3a2f2a' })).toEqual({ preset: 'PAPER', customColor: '#3a2f2a' })
    expect(theme({ preset: 'CUSTOM', customColor: ' #3A2F2A' })).toEqual({ preset: 'CUSTOM', customColor: '#3a2f2a' })
    expect(theme({ preset: 'CUSTOM', customColor: 'red' })).toEqual({ preset: 'CUSTOM', customColor: 'red' })
    expect(theme({ preset: 'CUSTOM', customColor: 0x3a2f2a })).toEqual({ preset: 'CUSTOM', customColor: '' })
  })

  it('網站設定的服務項目頁橫幅：舊資料沒有時為沒有照片、沒有文字；照片格式不符時視為未選', () => {
    const banner = (servicesBanner: unknown) => parsePayload('SITE_SETTINGS', { kind: 'SITE_SETTINGS', servicesBanner }).servicesBanner
    expect(banner(undefined)).toEqual({ image: null, text: '' })
    expect(banner({ image: { alt: '沒有編號' }, text: 3 })).toEqual({ image: null, text: '' })
    const image = { mediaId: 'm1', alt: '神像', focalX: 0.5, focalY: 0.1, zoom: 1 }
    expect(banner({ image, text: '說明' })).toEqual({ image, text: '說明' })
  })

  it('服務的日期表：舊資料沒有時為 null；缺的文字補空白，無效日期略過並由早到晚', () => {
    const schedule = (value: unknown) => parsePayload('SERVICE', { kind: 'SERVICE', schedule: value }).schedule
    expect(schedule(undefined)).toBeNull()
    expect(schedule(null)).toBeNull()
    expect(schedule({ title: '丁未年', groups: [{ name: '麒麟日', dates: ['2027-03-25', 'bad', '2027-02-30', 3, '2027-02-25'] }, 'x'] })).toEqual({
      title: '丁未年',
      note: '',
      groups: [{ name: '麒麟日', audience: '', summary: '', description: '', dates: ['2027-02-25', '2027-03-25'] }],
      annualSignup: '',
    })
  })

  it('服務的項目格子：舊資料沒有時為 null；缺的文字補空白，位置與照片格式不符時用預設', () => {
    const offerings = (value: unknown) => parsePayload('SERVICE', { kind: 'SERVICE', offerings: value }).offerings
    expect(offerings(undefined)).toBeNull()
    expect(offerings({ title: '其他補財庫法事', placement: 'BOTTOM', items: [{ name: '造庫法事', image: 'x' }, 3] })).toEqual({
      title: '其他補財庫法事',
      placement: 'BOTTOM',
      items: [{ name: '造庫法事', description: '', when: '', fee: '', image: null }],
    })
    expect(offerings({ placement: 'LEFT' })).toEqual({ title: '', placement: 'TOP', items: [] })
  })

  it('服務、宮廟與活動：清單欄位只留文字，報名連結與示範標記依格式轉換', () => {
    expect(parsePayload('SERVICE', { kind: 'SERVICE', name: '補運祭改', suitableFor: ['運勢不順', 3, null], sortOrder: 'x' })).toMatchObject({
      name: '補運祭改',
      suitableFor: ['運勢不順'],
      preparation: [],
      sortOrder: 0,
      image: null,
    })
    expect(parsePayload('TEMPLE', { kind: 'TEMPLE', mainDeityId: '', principles: ['敬天'] })).toMatchObject({ mainDeityId: null, principles: ['敬天'] })
    const event = parsePayload('EVENT', { kind: 'EVENT', registrationLink: { label: '線上報名' }, isDemo: 'true', date: '2027-03-01' })
    expect(event.registrationLink).toEqual({ label: '線上報名', href: '' })
    expect(event.isDemo).toBe(false)
    expect(event.date).toBe('2027-03-01')
  })
})
