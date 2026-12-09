import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ContentEntryView } from '../model/entry'
import type { DeityPayload } from '../model/payloads'
import DeityForm from './DeityForm'

/* 神明表單：分類、主祀額外欄位、slug 只作內部代稱、唯讀與錯誤顯示 */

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

function payloadOf(patch: Partial<DeityPayload> = {}): DeityPayload {
  return {
    kind: 'DEITY',
    name: '',
    category: 'COMPANION',
    description: null,
    image: null,
    statueCount: null,
    ancestralTemple: '',
    sortOrder: 0,
    ...patch,
  }
}

function entryOf(payload: DeityPayload): ContentEntryView<DeityPayload> {
  return {
    id: 'entry-1',
    kind: 'deities',
    slug: 'qingshui',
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
    booking: null,
  }
}

interface RenderOptions {
  payload?: DeityPayload
  errors?: Record<string, string>
  readOnly?: boolean
}

function render({ payload = payloadOf(), errors = {}, readOnly = false }: RenderOptions = {}): string {
  const form = createElement(DeityForm, {
    value: { slug: 'qingshui', payload },
    onChange: () => undefined,
    errors,
    entry: entryOf(payload),
    readOnly,
  })
  return renderToStaticMarkup(createElement(MemoryRouter, null, form))
}

/** 仍可操作的輸入元件與按鈕（沒有 readOnly 也沒有 disabled） */
function editableControls(html: string): string[] {
  const tags = html.match(/<(input|textarea|select|button)\b[^>]*>/g) ?? []
  return tags.filter((tag) => !/\s(readOnly|readonly|disabled)=""/.test(tag))
}

describe('DeityForm', () => {
  it('分類有主祀、陪祀、護法三種，並顯示名稱、介紹與照片', () => {
    const html = render({ payload: payloadOf({ name: '清水祖師' }) })
    expect(html).toMatch(/<option value="MAIN">主祀<\/option>/)
    expect(html).toMatch(/<option value="COMPANION" selected="">陪祀<\/option>/)
    expect(html).toMatch(/<option value="GUARDIAN">護法<\/option>/)
    expect(html).toMatch(/<label[^>]*>神明名稱<span/)
    expect(html).toContain('4／40')
    expect(html).toContain('data-rich="介紹"')
    expect(html).toContain('data-media="照片"')
    expect(html).toContain('內部代稱')
  })

  it('只有主祀顯示奉祀數量與祖廟', () => {
    expect(render()).not.toContain('奉祀數量')
    const html = render({ payload: payloadOf({ category: 'MAIN', statueCount: 3, ancestralTemple: '' }) })
    expect(html).toMatch(/<label[^>]*>奉祀數量<span/)
    expect(html).toMatch(/<label[^>]*>祖廟<span/)
    const countInput = html.match(/<input[^>]*type="number"[^>]*>/)?.[0] ?? ''
    expect(countInput).toContain('min="1"')
    expect(countInput).toContain('max="9999"')
    expect(countInput).toContain('value="3"')
    expect(html).toContain('href="/admin/content/temple"')
  })

  it('唯讀時分類、數量、文字與選圖都不可操作', () => {
    const payload = payloadOf({ category: 'MAIN' })
    expect(editableControls(render({ payload })).length).toBeGreaterThan(0)
    const html = render({ payload, readOnly: true })
    expect(editableControls(html)).toEqual([])
    expect(html).not.toContain('data-readonly="false"')
  })

  it('欄位錯誤標在欄位上', () => {
    const html = render({ payload: payloadOf({ category: 'MAIN' }), errors: { name: '請填寫神明名稱', statueCount: '奉祀數量不可超過 9999' } })
    expect(html).toContain('請填寫神明名稱')
    expect(html).toContain('奉祀數量不可超過 9999')
    expect(html.match(/aria-invalid="true"/g)?.length).toBe(2)
  })
})
