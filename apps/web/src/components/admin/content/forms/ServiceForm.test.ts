import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ContentEntryView, EntryBooking } from '../model/entry'
import type { ServicePayload } from '../model/payloads'
import ServiceForm from './ServiceForm'

/* 服務表單：欄位、字數提示、預約設定摘要（唯讀）、唯讀與錯誤顯示 */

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

function payloadOf(patch: Partial<ServicePayload> = {}): ServicePayload {
  return {
    kind: 'SERVICE',
    name: '',
    mark: '',
    tagline: '',
    intro: null,
    suitableFor: [],
    preparation: [],
    duration: '',
    fee: '',
    image: null,
    sortOrder: 0,
    seo: { title: '', description: '', ogImage: null },
    ...patch,
  }
}

function entryOf(payload: ServicePayload, booking: EntryBooking | null): ContentEntryView<ServicePayload> {
  return {
    id: 'entry-1',
    kind: 'services',
    slug: 'buyun-jigai',
    slugEditable: true,
    singleton: false,
    title: payload.name,
    draft: payload,
    draftVersion: 1,
    publishedPayload: null,
    publishedRevisionId: null,
    status: { published: false, everPublished: false, archived: false, hasUnpublishedChanges: true, review: 'none' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedByName: null,
    booking,
  }
}

interface RenderOptions {
  payload?: ServicePayload
  errors?: Record<string, string>
  readOnly?: boolean
  booking?: EntryBooking | null
}

function render({ payload = payloadOf(), errors = {}, readOnly = false, booking = null }: RenderOptions = {}): string {
  const form = createElement(ServiceForm, {
    value: { slug: 'buyun-jigai', payload },
    onChange: () => undefined,
    errors,
    entry: entryOf(payload, booking),
    readOnly,
  })
  return renderToStaticMarkup(createElement(MemoryRouter, null, form))
}

/** 仍可操作的輸入元件與按鈕（沒有 readOnly 也沒有 disabled） */
function editableControls(html: string): string[] {
  const tags = html.match(/<(input|textarea|select|button)\b[^>]*>/g) ?? []
  return tags.filter((tag) => !/\s(readOnly|readonly|disabled)=""/.test(tag))
}

const BOOKING: EntryBooking = { serviceId: 'svc-1', code: 'BUYUN', bookingEnabled: true, specialDateOnly: false }

describe('ServiceForm', () => {
  it('顯示 §10 的介紹欄位與字數提示', () => {
    const html = render({ payload: payloadOf({ name: '補運祭改', mark: '運' }) })
    for (const label of ['服務名稱', '代表字', '一句說明', '所需時間', '費用說明']) {
      expect(html).toMatch(new RegExp(`<label[^>]*>${label}<span`))
    }
    expect(html).toContain('4／40')
    expect(html).toContain('1／2')
    expect(html).toContain('data-rich="服務介紹"')
    expect(html).toContain('data-media="服務照片"')
    expect(html).toContain('適用情況')
    expect(html).toContain('準備事項')
    expect(html).toContain('/services/')
    expect(html).toContain('不會產生線上付款')
  })

  it('預約開關不在表單內，只顯示摘要並連到服務預約設定', () => {
    const html = render({ booking: BOOKING })
    expect(html).toContain('BUYUN')
    expect(html).toContain('開放中')
    expect(html).toContain('href="/admin/booking-services/svc-1"')
    expect(html).not.toContain('type="checkbox"')
  })

  it('沒有預約設定時提示並連到列表', () => {
    const html = render({ booking: null })
    expect(html).toContain('href="/admin/booking-services"')
  })

  it('唯讀時所有欄位、清單按鈕與選圖都不可操作', () => {
    const payload = payloadOf({ suitableFor: ['身體不適'], preparation: ['身分證'] })
    expect(editableControls(render({ booking: BOOKING, payload })).length).toBeGreaterThan(0)
    const html = render({ readOnly: true, booking: BOOKING, payload })
    expect(editableControls(html)).toEqual([])
    expect(html).not.toContain('data-readonly="false"')
    expect(html).not.toContain('新增適用情況')
  })

  it('欄位錯誤標在欄位上（可被聚焦），清單錯誤標在對應項目', () => {
    const html = render({
      payload: payloadOf({ suitableFor: ['第一項', '第二項'] }),
      errors: { name: '請填寫服務名稱', 'suitableFor.1': '每項不可超過 100 字' },
    })
    expect(html).toContain('請填寫服務名稱')
    expect(html).toMatch(/<input[^>]*aria-invalid="true"[^>]*value=""/)
    expect(html).toContain('每項不可超過 100 字')
  })
})
