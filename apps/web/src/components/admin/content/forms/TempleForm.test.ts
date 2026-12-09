import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentOption } from '../../../../hooks/admin/content/useContentOptions'
import type { ContentEntryView } from '../model/entry'
import type { TemplePayload } from '../model/payloads'
import TempleForm from './TempleForm'

/* 宮廟表單：§11.1 欄位、主祀只能選已發布的主祀神明、失效引用提示、唯讀 */

const mocks = vi.hoisted(() => ({ options: [] as ContentOption[], loaded: true }))

// 引用選單：測試直接提供選項（刻意混入未發布與非主祀，確認表單自己再過濾）
vi.mock('../../../../hooks/admin/content/useContentOptions', () => ({
  useContentOptions: () => ({ options: mocks.options, query: { isSuccess: mocks.loaded, isError: false } }),
}))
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

const DEITIES: ContentOption[] = [
  { id: 'main-published', title: '主祀甲', published: true, category: 'MAIN' },
  { id: 'main-draft', title: '主祀乙', published: false, category: 'MAIN' },
  { id: 'companion', title: '陪祀丙', published: true, category: 'COMPANION' },
]

function payloadOf(patch: Partial<TemplePayload> = {}): TemplePayload {
  return {
    kind: 'TEMPLE',
    name: '',
    shortName: '',
    subName: '',
    lineage: '',
    principles: [],
    history: null,
    image: null,
    mainDeityId: null,
    seo: { title: '', description: '', ogImage: null },
    ...patch,
  }
}

function entryOf(payload: TemplePayload): ContentEntryView<TemplePayload> {
  return {
    id: 'entry-temple',
    kind: 'temple',
    slug: null,
    slugEditable: false,
    singleton: true,
    title: payload.name,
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
  payload?: TemplePayload
  errors?: Record<string, string>
  readOnly?: boolean
}

function render({ payload = payloadOf(), errors = {}, readOnly = false }: RenderOptions = {}): string {
  const form = createElement(TempleForm, { value: { slug: '', payload }, onChange: () => undefined, errors, entry: entryOf(payload), readOnly })
  return renderToStaticMarkup(createElement(MemoryRouter, null, form))
}

/** 仍可操作的輸入元件與按鈕（沒有 readOnly 也沒有 disabled） */
function editableControls(html: string): string[] {
  const tags = html.match(/<(input|textarea|select|button)\b[^>]*>/g) ?? []
  return tags.filter((tag) => !/\s(readOnly|readonly|disabled)=""/.test(tag))
}

describe('TempleForm', () => {
  beforeEach(() => {
    mocks.options = DEITIES
    mocks.loaded = true
  })

  it('顯示宮名、簡稱、附名、宗派、宗旨、沿革與宮內照片', () => {
    const html = render({ payload: payloadOf({ principles: ['道', '德'] }) })
    for (const label of ['宮名', '簡稱', '附名', '宗派', '主祀神明']) {
      expect(html).toMatch(new RegExp(`<label[^>]*>${label}<span`))
    }
    expect(html).toContain('0／60')
    expect(html).toContain('宗旨')
    expect(html).toContain('value="道"')
    expect(html).toContain('data-rich="沿革"')
    expect(html).toContain('data-media="宮內照片"')
    // 單筆內容沒有 slug
    expect(html).not.toContain('網址代稱')
  })

  it('主祀只列出已發布、分類為主祀的神明', () => {
    const html = render()
    expect(html).toContain('<option value="main-published">主祀甲</option>')
    expect(html).not.toContain('main-draft')
    expect(html).not.toContain('companion')
  })

  it('目前的主祀已無法引用時保留顯示並提示改選', () => {
    const html = render({ payload: payloadOf({ mainDeityId: 'main-draft' }) })
    expect(html).toMatch(/<option value="main-draft" selected="">主祀乙（無法引用）<\/option>/)
    expect(html).toContain('請改選後再發布')
    expect(html).toMatch(/<select[^>]*aria-invalid="true"/)
  })

  it('沒有可選的主祀時提示先發布神明', () => {
    mocks.options = [DEITIES[1]]
    expect(render()).toContain('目前沒有已發布的主祀神明')
  })

  it('唯讀時所有欄位、清單按鈕、選單與選圖都不可操作', () => {
    const payload = payloadOf({ principles: ['道'], mainDeityId: 'main-published' })
    expect(editableControls(render({ payload })).length).toBeGreaterThan(0)
    const html = render({ payload, readOnly: true })
    expect(editableControls(html)).toEqual([])
    expect(html).not.toContain('data-readonly="false"')
  })

  it('欄位錯誤標在欄位上', () => {
    const html = render({ errors: { name: '請填寫宮名', shortName: '請填寫簡稱' } })
    expect(html).toContain('請填寫宮名')
    expect(html).toContain('請填寫簡稱')
    expect(html.match(/aria-invalid="true"/g)?.length).toBe(2)
  })
})
