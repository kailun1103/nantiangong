import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ContentOption } from '../../../../hooks/admin/content/useContentOptions'
import type { ContentEntryView } from '../model/entry'
import { HOME_SECTION_TYPES, type HomePayload } from '../model/payloads'
import HomeForm from './HomeForm'

/* 首頁表單：主視覺欄位、固定區塊順序與顯示、精選只能選已發布項目、唯讀 */

const mocks = vi.hoisted(() => ({ options: {} as Record<string, ContentOption[]> }))

// 引用選單：測試直接提供選項（刻意混入未發布項目，確認表單只列出已發布）
vi.mock('../../../../hooks/admin/content/useContentOptions', () => ({
  useContentOptions: (kind: string) => ({ options: mocks.options[kind] ?? [], query: { isSuccess: true, isError: false } }),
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

const SERVICES: ContentOption[] = [
  { id: 'svc-a', title: '服務甲', published: true, category: null },
  { id: 'svc-b', title: '服務乙', published: true, category: null },
  { id: 'svc-draft', title: '服務草稿', published: false, category: null },
]
const PRIESTS: ContentOption[] = [{ id: 'priest-a', title: '道長甲', published: true, category: null }]

function payloadOf(patch: Partial<HomePayload> = {}): HomePayload {
  return {
    kind: 'HOME',
    heroImage: null,
    tagline: '',
    lead: '',
    intro: null,
    primaryCta: null,
    interiorImage: null,
    sections: HOME_SECTION_TYPES.map((type) => ({ type, visible: true })),
    featuredServiceIds: [],
    featuredPriestIds: [],
    seo: { title: '', description: '', ogImage: null },
    ...patch,
  }
}

function entryOf(payload: HomePayload): ContentEntryView<HomePayload> {
  return {
    id: 'entry-home',
    kind: 'home',
    slug: null,
    slugEditable: false,
    singleton: true,
    title: '首頁',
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
  payload?: HomePayload
  errors?: Record<string, string>
  readOnly?: boolean
}

function render({ payload = payloadOf(), errors = {}, readOnly = false }: RenderOptions = {}): string {
  const form = createElement(HomeForm, { value: { slug: '', payload }, onChange: () => undefined, errors, entry: entryOf(payload), readOnly })
  return renderToStaticMarkup(createElement(MemoryRouter, null, form))
}

/** 仍可操作的輸入元件與按鈕（沒有 readOnly 也沒有 disabled） */
function editableControls(html: string): string[] {
  const tags = html.match(/<(input|textarea|select|button)\b[^>]*>/g) ?? []
  return tags.filter((tag) => !/\s(readOnly|readonly|disabled)=""/.test(tag))
}

describe('HomeForm', () => {
  beforeEach(() => {
    mocks.options = { SERVICE: SERVICES, PRIEST: PRIESTS }
  })

  it('顯示主視覺、標語、說明、主要按鈕、簡介與宮內照片', () => {
    const html = render({ payload: payloadOf({ tagline: '一句話' }) })
    expect(html).toContain('data-media="主視覺照片"')
    expect(html).toMatch(/<label[^>]*>主標語<span/)
    expect(html).toContain('3／100')
    expect(html).toMatch(/<label[^>]*>簡短說明<span/)
    expect(html).toContain('主要按鈕')
    expect(html).toContain('data-rich="本宮簡介"')
    expect(html).toContain('data-media="宮內照片"')
    expect(html).toContain('href="/admin/content/temple"')
    expect(html).toContain('href="/admin/content/site-settings"')
  })

  it('固定區塊依 payload 順序列出，排序按鈕名稱為「上移／下移 <區塊名稱>」', () => {
    const sections = [
      { type: 'intro' as const, visible: true },
      { type: 'hero' as const, visible: false },
      { type: 'services' as const, visible: true },
      { type: 'events' as const, visible: true },
      { type: 'priest' as const, visible: true },
      { type: 'contact' as const, visible: true },
    ]
    const html = render({ payload: payloadOf({ sections }) })
    const order = ['宗旨與介紹', '主視覺', '服務', '近期活動', '道長', '聯絡'].map((name) => html.indexOf(`上移 ${name}<`))
    expect(order.every((index) => index >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    for (const name of ['主視覺', '宗旨與介紹', '服務', '近期活動', '道長', '聯絡']) expect(html).toContain(`下移 ${name}<`)
    expect(html).toContain('已隱藏・主視覺照片')
    // 隱藏的區塊：顯示勾選框未勾選
    expect(html).toMatch(/<input type="checkbox" class="[^"]*"\/><span[^>]*>顯示<span class="sr-only">「主視覺」區塊/)
  })

  it('精選只能加入已發布的項目，已選的不重複列出', () => {
    const html = render({ payload: payloadOf({ featuredServiceIds: ['svc-a'] }) })
    expect(html).toContain('<option value="svc-b">服務乙</option>')
    expect(html).not.toContain('<option value="svc-a">')
    expect(html).not.toContain('<option value="svc-draft">')
    expect(html).toContain('另有 1 個服務尚未發布')
    expect(html).toContain('上移 服務甲<')
    expect(html).toContain('移除 服務甲<')
  })

  it('已選的項目後來未發布時保留顯示並提示移除', () => {
    const html = render({ payload: payloadOf({ featuredServiceIds: ['svc-draft'] }) })
    expect(html).toContain('這個服務尚未發布或已封存')
    expect(html).toMatch(/<fieldset[^>]*aria-invalid="true"[^>]*tabindex="-1"/i)
  })

  it('精選道長達上限時不能再加入', () => {
    const ids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
    mocks.options = { SERVICE: SERVICES, PRIEST: ids.map((id) => ({ id, title: id, published: true, category: null })) }
    const html = render({ payload: payloadOf({ featuredPriestIds: ids }) })
    expect(html).toContain('已達上限 6 項')
  })

  it('唯讀時欄位、區塊排序、顯示開關、精選與選圖都不可操作', () => {
    const payload = payloadOf({ featuredServiceIds: ['svc-a', 'svc-b'], featuredPriestIds: ['priest-a'], primaryCta: { label: '線上預約', href: '/appointment' } })
    expect(editableControls(render({ payload })).length).toBeGreaterThan(0)
    const html = render({ payload, readOnly: true })
    expect(editableControls(html)).toEqual([])
    expect(html).not.toContain('data-readonly="false"')
    expect(html).not.toContain('移除 服務甲')
  })

  it('區塊與精選的伺服器錯誤可被聚焦', () => {
    const html = render({
      payload: payloadOf({ featuredPriestIds: ['priest-a'] }),
      errors: { sections: '六個首頁區塊必須各出現一次', 'featuredPriestIds.0': '引用的道長已下架' },
    })
    expect(html).toContain('六個首頁區塊必須各出現一次')
    expect(html).toContain('引用的道長已下架')
    // 兩個群組都標示錯誤且可程式聚焦（focusFirstError 依 aria-invalid 找第一個錯誤）
    expect(html.match(/aria-invalid="true"[^>]*tabindex="-1"/gi)?.length).toBe(2)
  })
})
