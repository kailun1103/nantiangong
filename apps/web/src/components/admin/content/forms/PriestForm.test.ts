import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ContentEntryView } from '../model/entry'
import type { PriestPayload } from '../model/payloads'
import PriestForm from './PriestForm'

/* 道長表單：§11.3 欄位、slug 只作內部代稱、唯讀與錯誤顯示 */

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

function payloadOf(patch: Partial<PriestPayload> = {}): PriestPayload {
  return { kind: 'PRIEST', name: '', daoName: '', lineage: '', bio: null, image: null, sortOrder: 0, ...patch }
}

function entryOf(payload: PriestPayload, slugEditable: boolean): ContentEntryView<PriestPayload> {
  return {
    id: 'entry-1',
    kind: 'priests',
    slug: 'priest-1',
    slugEditable,
    singleton: false,
    title: payload.name,
    draft: payload,
    draftVersion: 1,
    publishedPayload: null,
    publishedRevisionId: null,
    status: { published: !slugEditable, everPublished: !slugEditable, archived: false, hasUnpublishedChanges: true, review: 'none' },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    updatedByName: null,
    booking: null,
  }
}

interface RenderOptions {
  payload?: PriestPayload
  errors?: Record<string, string>
  readOnly?: boolean
  slugEditable?: boolean
}

function render({ payload = payloadOf(), errors = {}, readOnly = false, slugEditable = true }: RenderOptions = {}): string {
  const form = createElement(PriestForm, {
    value: { slug: 'priest-1', payload },
    onChange: () => undefined,
    errors,
    entry: entryOf(payload, slugEditable),
    readOnly,
  })
  return renderToStaticMarkup(createElement(MemoryRouter, null, form))
}

/** 仍可操作的輸入元件與按鈕（沒有 readOnly 也沒有 disabled） */
function editableControls(html: string): string[] {
  const tags = html.match(/<(input|textarea|select|button)\b[^>]*>/g) ?? []
  return tags.filter((tag) => !/\s(readOnly|readonly|disabled)=""/.test(tag))
}

describe('PriestForm', () => {
  it('顯示姓名、法號、宗派、經歷與肖像', () => {
    const html = render({ payload: payloadOf({ name: '王道長' }) })
    for (const label of ['姓名', '法號', '宗派']) {
      expect(html).toMatch(new RegExp(`<label[^>]*>${label}<span`))
    }
    expect(html).toContain('3／40')
    expect(html).toContain('data-rich="經歷"')
    expect(html).toContain('data-media="肖像"')
    expect(html).toContain('href="/admin/content/home"')
  })

  it('slug 只是內部代稱，發布過後鎖定', () => {
    expect(render()).toContain('內部代稱')
    const slugInput = render({ slugEditable: false }).match(/<input[^>]*value="priest-1"[^>]*>/)?.[0]
    expect(slugInput).toMatch(/\s(readOnly|readonly)=""/)
  })

  it('唯讀時所有欄位與選圖都不可操作', () => {
    expect(editableControls(render()).length).toBeGreaterThan(0)
    const html = render({ readOnly: true })
    expect(editableControls(html)).toEqual([])
    expect(html).not.toContain('data-readonly="false"')
  })

  it('欄位錯誤標在欄位上', () => {
    const html = render({ errors: { name: '請填寫姓名', slug: '這個代稱已被使用' } })
    expect(html).toContain('請填寫姓名')
    expect(html).toContain('這個代稱已被使用')
    expect(html.match(/aria-invalid="true"/g)?.length).toBe(2)
  })
})
