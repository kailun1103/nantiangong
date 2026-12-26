import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ContentEntryView } from '../model/entry'
import type { SiteSettingsPayload } from '../model/payloads'
import SiteSettingsForm from './SiteSettingsForm'

/* 網站資訊表單：E2E 約定的 label、格式提示、預約窗口範圍、隱私告知標示、唯讀 */

// 選圖與長文編輯器需要瀏覽器與媒體 API，測試以標記元素代替
vi.mock('../fields/ContentMediaPicker', async () => {
  const { createElement } = await import('react')
  return {
    default: ({ label, readOnly = false }: { label: string; readOnly?: boolean }) =>
      createElement('div', { 'data-media': label, 'data-readonly': String(readOnly) }),
  }
})
vi.mock('../fields/RichTextField', async () => {
  const { createElement } = await import('react')
  return {
    default: ({ label, readOnly = false }: { label: string; readOnly?: boolean }) =>
      createElement('div', { 'data-rich': label, 'data-readonly': String(readOnly) }),
  }
})

function payloadOf(patch: Partial<SiteSettingsPayload> = {}): SiteSettingsPayload {
  return {
    kind: 'SITE_SETTINGS',
    phoneDisplay: '',
    phoneTel: '',
    lineUrl: '',
    instagramAccounts: [],
    facebookAccounts: [],
    address: { line1: '', line2: '', floor: '' },
    mapQuery: '',
    mrt: '',
    parking: '',
    openingHours: '',
    seo: { siteTitle: '', description: '', ogImage: null },
    privacyNotice: null,
    bookingNotice: '',
    bookingWindow: { startOffsetDays: 1, days: 30 },
    headerTheme: { preset: 'PAPER', customColor: '' },
    servicesBanner: { image: null, text: '' },
    ...patch,
  }
}

function entryOf(payload: SiteSettingsPayload): ContentEntryView<SiteSettingsPayload> {
  return {
    id: 'entry-site',
    kind: 'site-settings',
    slug: null,
    slugEditable: false,
    singleton: true,
    title: '網站資訊',
    draft: payload,
    draftVersion: 1,
    publishedPayload: null,
    publishedRevisionId: null,
    status: { published: true, everPublished: true, archived: false, hasUnpublishedChanges: true, review: 'none' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedByName: null,
    booking: null,
  }
}

interface RenderOptions {
  payload?: SiteSettingsPayload
  errors?: Record<string, string>
  readOnly?: boolean
}

function render({ payload = payloadOf(), errors = {}, readOnly = false }: RenderOptions = {}): string {
  return renderToStaticMarkup(
    createElement(SiteSettingsForm, { value: { slug: '', payload }, onChange: () => undefined, errors, entry: entryOf(payload), readOnly }),
  )
}

/** 仍可操作的輸入元件與按鈕（沒有 readOnly 也沒有 disabled） */
function editableControls(html: string): string[] {
  const tags = html.match(/<(input|textarea|select|button)\b[^>]*>/g) ?? []
  return tags.filter((tag) => !/\s(readOnly|readonly|disabled)=""/.test(tag))
}

/** 依 label 文字找到對應的 input */
function inputFor(html: string, label: string): string {
  const id = html.match(new RegExp(`<label for="([^"]+)"[^>]*>${label}<span`))?.[1]
  if (!id) throw new Error(`找不到欄位：${label}`)
  return html.match(new RegExp(`<(input|textarea)[^>]*id="${id}"[^>]*>`))?.[0] ?? ''
}

/** 頂端列配色的選項（依 value 找 radio） */
function radioFor(html: string, value: string): string {
  return html.match(new RegExp(`<input type="radio"[^>]*value="${value}"[^>]*>`))?.[0] ?? ''
}

describe('SiteSettingsForm', () => {
  it('E2E 約定的 label 都存在且對應到輸入欄位', () => {
    const html = render()
    for (const label of ['顯示電話', '撥號電話', '官方 LINE 網址', '地址（縣市區）', '地址（路街門牌）', '樓層']) {
      expect(inputFor(html, label)).toMatch(/^<input/)
    }
    for (const label of ['地圖查詢文字', '捷運交通', '停車', '開放時間', '網站標題', '預設描述', '預約告知']) {
      expect(inputFor(html, label)).toMatch(/^<(input|textarea)/)
    }
    expect(html).toContain('data-media="預設分享圖（OG）"')
    expect(html).toContain('data-rich="隱私告知"')
  })

  it('隱私告知說明留空時使用內建全文，不再標示「待宮方確認」', () => {
    expect(render()).toContain('留空時，官網顯示內建的隱私權告知全文')
    expect(render()).not.toContain('待宮方確認')
  })

  it('地址由拆分欄位組成完整地址', () => {
    const html = render({ payload: payloadOf({ address: { line1: '甲市乙區', line2: '丙路1號', floor: '2樓' } }) })
    expect(html).toContain('甲市乙區丙路1號2樓')
  })

  it('撥號電話與 LINE 網址格式不符時在欄位旁提示', () => {
    const html = render({ payload: payloadOf({ phoneTel: '02-1234-5678', lineUrl: 'http://line.example' }) })
    expect(html).toContain('只能包含數字')
    expect(html).toContain('請輸入 https:// 開頭的完整網址')
    expect(inputFor(html, '撥號電話')).toContain('aria-invalid="true"')
    expect(inputFor(html, '官方 LINE 網址')).toContain('aria-invalid="true"')
    const valid = render({ payload: payloadOf({ phoneTel: '+886212345678', lineUrl: 'https://line.example/abc' }) })
    expect(valid).not.toContain('aria-invalid="true"')
    expect(valid).toContain('tel:+886212345678')
  })

  it('Instagram 帳號：每個帳號有說明與網址，顯示官網上的帳號名稱；網址格式不符時提示', () => {
    const empty = render()
    expect(empty).toContain('新增 Instagram 帳號')
    expect(empty).not.toContain('帳號 1')
    const html = render({
      payload: payloadOf({
        instagramAccounts: [
          { label: '南天宮', url: 'https://www.instagram.com/nantiangong/' },
          { label: '', url: 'http://instagram.com/x' },
        ],
      }),
    })
    expect(html).toContain('帳號 1')
    expect(html).toContain('帳號 2')
    expect(html).toContain('value="南天宮"')
    expect(html).toContain('官網顯示為：@nantiangong')
    expect(html).toContain('請輸入 https:// 開頭的完整網址')
    const serverError = render({
      payload: payloadOf({ instagramAccounts: [{ label: '', url: '' }] }),
      errors: { 'instagramAccounts.0.url': '請填寫 Instagram 網址，或刪除這個帳號' },
    })
    expect(serverError).toContain('請填寫 Instagram 網址，或刪除這個帳號')
  })

  it('Facebook 帳號：與 Instagram 分開填寫，顯示官網上的專頁名稱；伺服器錯誤對應到 Facebook 欄位', () => {
    const empty = render()
    expect(empty).toContain('新增 Facebook 帳號')
    const html = render({
      payload: payloadOf({
        facebookAccounts: [
          { label: '南天宮', url: 'https://www.facebook.com/nantiangong/' },
          { label: '', url: 'https://www.facebook.com/profile.php?id=100064000000000' },
        ],
      }),
    })
    expect(html).toContain('placeholder="https://www.facebook.com/粉絲專頁名稱/"')
    expect(html).toContain('官網顯示為：@nantiangong')
    expect(html).toContain('官網顯示為：www.facebook.com/profile.php?id=100064000000000')
    const serverError = render({
      payload: payloadOf({ facebookAccounts: [{ label: '', url: '' }] }),
      errors: { 'facebookAccounts.0.url': '請填寫 Facebook 網址，或刪除這個帳號' },
    })
    expect(serverError).toContain('請填寫 Facebook 網址，或刪除這個帳號')
  })

  it('預約窗口：開始天數 0–14、可預約天數 1–180，並以白話說明目前設定', () => {
    const html = render({ payload: payloadOf({ bookingWindow: { startOffsetDays: 1, days: 30 } }) })
    const start = inputFor(html, '開始天數')
    expect(start).toContain('min="0"')
    expect(start).toContain('max="14"')
    expect(start).toContain('value="1"')
    const days = inputFor(html, '可預約天數')
    expect(days).toContain('min="1"')
    expect(days).toContain('max="180"')
    expect(days).toContain('value="30"')
    expect(html).toContain('從明天起的 30 天內')
    expect(render({ payload: payloadOf({ bookingWindow: { startOffsetDays: 0, days: 7 } }) })).toContain('從今天起的 7 天內')
  })

  it('唯讀時所有欄位與選圖都不可操作', () => {
    expect(editableControls(render()).length).toBeGreaterThan(0)
    const html = render({ readOnly: true })
    expect(editableControls(html)).toEqual([])
    expect(html).not.toContain('data-readonly="false"')
    // 自訂底色的色盤與色碼欄位也不可操作
    const custom = render({ readOnly: true, payload: payloadOf({ headerTheme: { preset: 'CUSTOM', customColor: '#3a2f2a' } }) })
    expect(custom).toContain('type="color"')
    expect(editableControls(custom)).toEqual([])
  })

  it('外觀：頂端列配色有五個選項（米白標示預設），選目前的配色；自訂時才顯示自訂底色欄位', () => {
    const html = render()
    expect(html).toContain('外觀')
    expect(html.match(/<input type="radio"/g)?.length).toBe(5)
    for (const label of ['米白', '淺米', '深墨', '朱紅', '自訂']) expect(html).toContain(`>${label}`)
    expect(radioFor(html, 'PAPER')).toContain('checked=""')
    expect(radioFor(html, 'CUSTOM')).not.toContain('checked=""')
    expect(html).not.toContain('type="color"')
    const custom = render({ payload: payloadOf({ headerTheme: { preset: 'CUSTOM', customColor: '#3a2f2a' } }) })
    expect(radioFor(custom, 'CUSTOM')).toContain('checked=""')
    expect(inputFor(custom, '自訂底色')).toContain('value="#3a2f2a"')
  })

  it('外觀：自訂底色的伺服器錯誤標在色碼欄位；沒有選自訂時顯示在整組選項下方', () => {
    const message = '請選擇自訂底色，或改用其他配色'
    const custom = render({ payload: payloadOf({ headerTheme: { preset: 'CUSTOM', customColor: '#3a2f2a' } }), errors: { 'headerTheme.customColor': message } })
    expect(inputFor(custom, '自訂底色')).toContain('aria-invalid="true"')
    expect(custom).toContain(message)
    const preset = render({ payload: payloadOf({ headerTheme: { preset: 'INK', customColor: '' } }), errors: { 'headerTheme.customColor': message } })
    expect(preset).toMatch(/<fieldset[^>]*aria-invalid="true"[^>]*tabindex="-1"/i)
    expect(preset).toContain(message)
  })

  it('服務項目頁橫幅：可選照片、填說明文字；錯誤標在說明文字', () => {
    const html = render({ payload: payloadOf({ servicesBanner: { image: null, text: '每月都有科儀' } }) })
    expect(html).toContain('服務項目頁橫幅')
    expect(html).toContain('data-media="橫幅照片"')
    expect(html).toContain('>每月都有科儀</textarea>')
    const failed = render({ errors: { 'servicesBanner.text': '說明文字太長' } })
    expect(inputFor(failed, '說明文字')).toContain('aria-invalid="true"')
    expect(failed).toContain('說明文字太長')
  })

  it('巢狀欄位的伺服器錯誤標在對應欄位', () => {
    const html = render({ errors: { 'address.line1': '請填寫地址第一行', 'bookingWindow.days': '可預約天數不可超過 180 天' } })
    expect(inputFor(html, '地址（縣市區）')).toContain('aria-invalid="true"')
    expect(inputFor(html, '可預約天數')).toContain('aria-invalid="true"')
    expect(html).toContain('請填寫地址第一行')
    expect(html).toContain('可預約天數不可超過 180 天')
  })
})
