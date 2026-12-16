// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, screen, waitFor, within } from '@testing-library/react'
import { focusManager } from '@tanstack/react-query'
import type { components } from '@nantiangong/contracts'
import { contentKeys } from '../../../../hooks/admin/content/keys'
import type { ApiContentKind } from '../../../../pages/admin/content/kinds'
import { stubFetch, type FetchHandler } from '../../../../test-support/fetch'
import { apiErrorResponse, deferred, generalAdmin, jsonResponse } from '../../../../test-support/fixtures'
import { renderWithProviders } from '../../../../test-support/render'
import PendingChangesButton from './PendingChangesButton'
import PublishChangesPanel from './PublishChangesPanel'

/*
 * 發布變更（/admin/publish）與頂列的「發布變更」按鈕，以假的內容 API 驗證：
 * - 預設全部勾選，檢查沒通過的不能勾選並寫出原因，下架中的內容不列入；
 * - 引用同一批還沒上線的項目時會一起發布，取消勾選該項目後改為不能發布；
 * - 依引用順序一次發布一筆，失敗的繼續下一筆，引用失敗項目的略過，最後列出結果；
 * - 頂列的數字在內容變更、切回視窗後更新。
 */

type Schemas = components['schemas']

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  focusManager.setFocused(undefined)
})

/* ---------- 假的內容 API ---------- */

interface FakeEntry {
  kind: ApiContentKind
  id: string
  title: string
  version: number
  draft: Record<string, unknown>
  /** 目前的公開版本；從未發布或下架中為 null */
  published: Record<string, unknown> | null
  everPublished: boolean
  /** 草稿與公開版本不同（或從未發布） */
  changed: boolean
  category?: 'MAIN' | 'COMPANION' | 'GUARDIAN'
  check: Schemas['ContentPublishCheckDto']
  /** 發布時的回應；未設定時發布成功 */
  publishResponse?: () => Response
}

const SINGLETONS: readonly ApiContentKind[] = ['HOME', 'TEMPLE', 'SITE_SETTINGS']
const AT = '2026-12-10T02:00:00.000Z'
const EDITOR = { id: 'u1', displayName: '管理員甲' }
const OK_CHECK: Schemas['ContentPublishCheckDto'] = { ok: true, unchanged: false, issues: [] }
type Payload = Schemas['ContentEntryDetailDto']['draft']

function listDto(entry: FakeEntry): Schemas['ContentListItemDto'] {
  const singleton = SINGLETONS.includes(entry.kind)
  return {
    id: entry.id,
    kind: entry.kind,
    key: singleton ? entry.kind : null,
    slug: singleton ? null : `slug-${entry.id.slice(0, 4)}`,
    title: entry.title,
    category: entry.category ?? null,
    date: null,
    sortOrder: null,
    publishedSortOrder: null,
    published: entry.published !== null,
    publishedRevisionNo: entry.published ? 1 : null,
    hasUnpublishedChanges: entry.changed,
    reviewPending: false,
    archivedAt: null,
    firstPublishedAt: entry.everPublished ? '2026-01-01T00:00:00.000Z' : null,
    draftVersion: entry.version,
    updatedAt: AT,
    lastEditedBy: EDITOR,
    lastEditedAt: AT,
  }
}

function detailDto(entry: FakeEntry): Schemas['ContentEntryDetailDto'] {
  const singleton = SINGLETONS.includes(entry.kind)
  return {
    id: entry.id,
    kind: entry.kind,
    key: singleton ? entry.kind : null,
    slug: singleton ? null : `slug-${entry.id.slice(0, 4)}`,
    slugEditable: !entry.everPublished && !singleton,
    singleton,
    title: entry.title,
    draftVersion: entry.version,
    draft: { kind: entry.kind, ...entry.draft } as Payload,
    published: entry.published
      ? { payload: { kind: entry.kind, ...entry.published } as Payload, revisionId: `rev-${entry.id}`, revisionNo: 1, publishedAt: AT }
      : null,
    hasUnpublishedChanges: entry.changed,
    review: null,
    archivedAt: null,
    firstPublishedAt: entry.everPublished ? '2026-01-01T00:00:00.000Z' : null,
    createdAt: AT,
    updatedAt: AT,
    lastEditedBy: EDITOR,
    lastEditedAt: AT,
    booking: null,
  }
}

const CONTENT_PATH = /^\/api\/v1\/admin\/content\/([A-Z_]+)(?:\/([^/]+)(?:\/([a-z-]+))?)?$/

/** 依 entries 回應內容 API；發布成功後該筆沒有未發布的修改，下一次列表就不再出現 */
function contentApi(entries: FakeEntry[], options: { publishGate?: () => Promise<void> } = {}): FetchHandler {
  return async (request, url) => {
    if (url.pathname === '/api/v1/auth/csrf') return jsonResponse({ data: { token: 'csrf-test' } })
    const match = CONTENT_PATH.exec(url.pathname)
    if (!match) return apiErrorResponse(404, 'NOT_FOUND', '找不到')
    const [, kind, id, action] = match
    if (!id) {
      const onlyChanged = url.searchParams.get('hasUnpublishedChanges') === 'true'
      const items = entries.filter((entry) => entry.kind === kind && (!onlyChanged || entry.changed))
      return jsonResponse({ data: items.map(listDto), meta: { page: 1, pageSize: 100, total: items.length } })
    }
    const entry = entries.find((candidate) => candidate.kind === kind && candidate.id === id)
    if (!entry) return apiErrorResponse(404, 'NOT_FOUND', '找不到此內容')
    if (request.method === 'GET' && !action) return jsonResponse({ data: detailDto(entry) })
    if (request.method === 'GET' && action === 'publish-check') return jsonResponse({ data: entry.check })
    if (request.method === 'POST' && action === 'publish') {
      await options.publishGate?.()
      if (entry.publishResponse) return entry.publishResponse()
      const body = (await request.json()) as { expectedVersion: number }
      if (body.expectedVersion !== entry.version) return apiErrorResponse(409, 'EDIT_CONFLICT', '資料已由其他人修改，請重新讀取')
      entry.published = { ...entry.draft }
      entry.everPublished = true
      entry.changed = false
      entry.version += 1
      return jsonResponse({ data: { status: 'PUBLISHED', message: '已發布', revisionNo: 2, entry: detailDto(entry) } })
    }
    return apiErrorResponse(404, 'NOT_FOUND', '找不到')
  }
}

/* ---------- 測試資料 ---------- */

const SERVICE_ID = '11111111-1111-4111-8111-111111111111'
const EVENT_ID = '22222222-2222-4222-8222-222222222222'
const PRIEST_ID = '33333333-3333-4333-8333-333333333333'
const DEITY_ID = '44444444-4444-4444-8444-444444444444'
const HOME_ID = '55555555-5555-4555-8555-555555555555'
const SETTINGS_ID = '66666666-6666-4666-8666-666666666666'

/** 新增、還沒上線過的服務 */
function newService(patch: Partial<FakeEntry> = {}): FakeEntry {
  return { kind: 'SERVICE', id: SERVICE_ID, title: '平安燈', version: 4, draft: { name: '平安燈' }, published: null, everPublished: false, changed: true, check: OK_CHECK, ...patch }
}

/** 已發布、改了標題的活動 */
function changedEvent(patch: Partial<FakeEntry> = {}): FakeEntry {
  return {
    kind: 'EVENT',
    id: EVENT_ID,
    title: '中元普渡法會',
    version: 7,
    draft: { title: '中元普渡法會', date: '2026-08-20' },
    published: { title: '中元法會', date: '2026-08-20' },
    everPublished: true,
    changed: true,
    check: OK_CHECK,
    ...patch,
  }
}

/** 缺少法號的新道長 */
function incompletePriest(): FakeEntry {
  return {
    kind: 'PRIEST',
    id: PRIEST_ID,
    title: '林道長',
    version: 2,
    draft: { name: '林道長' },
    published: null,
    everPublished: false,
    changed: true,
    check: { ok: false, unchanged: false, issues: [{ path: 'daoName', category: 'MISSING', message: '請填寫法號' }] },
  }
}

/** 下架中、草稿另有修改的神明（不能在這裡重新上線） */
function withdrawnDeity(): FakeEntry {
  return {
    kind: 'DEITY',
    id: DEITY_ID,
    title: '下架的神明',
    version: 5,
    draft: { name: '下架的神明', category: 'COMPANION' },
    published: null,
    everPublished: true,
    changed: true,
    category: 'COMPANION',
    check: OK_CHECK,
  }
}

/** 首頁：精選服務改選了還沒上線的平安燈（正式後端逐欄回報引用問題） */
function homeFeaturingService(): FakeEntry {
  return {
    kind: 'HOME',
    id: HOME_ID,
    title: '首頁',
    version: 9,
    draft: { tagline: '新標語', featuredServiceIds: [SERVICE_ID] },
    published: { tagline: '舊標語', featuredServiceIds: [] },
    everPublished: true,
    changed: true,
    check: { ok: false, unchanged: false, issues: [{ path: 'featuredServiceIds.0', category: 'REFERENCE', message: '引用的服務尚未發布' }] },
  }
}

function changedSettings(): FakeEntry {
  return {
    kind: 'SITE_SETTINGS',
    id: SETTINGS_ID,
    title: '網站資訊與 SEO',
    version: 3,
    draft: { phoneDisplay: '02-1234-5678' },
    published: { phoneDisplay: '02-0000-0000' },
    everPublished: true,
    changed: true,
    check: OK_CHECK,
  }
}

/* ---------- 畫面輔助 ---------- */

const checkbox = (title: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: `發布「${title}」` })

function card(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { level: 3, name: new RegExp(`^${title}`) })
  const item = heading.closest('li')
  if (!item) throw new Error(`找不到「${title}」的項目`)
  return item
}

const publishButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /發布勾選的|發布中/ })

function publishedKinds(requests: Request[]): string[] {
  return requests.filter((request) => request.method === 'POST' && request.url.endsWith('/publish')).map((request) => new URL(request.url).pathname.split('/')[5])
}

/* ---------- 發布變更頁 ---------- */

describe('PublishChangesPanel', () => {
  it('列出所有還沒發布的修改：預設勾選，檢查沒通過的不能勾選並寫出原因；下架中的內容不列入', async () => {
    stubFetch(contentApi([newService(), changedEvent(), incompletePriest(), withdrawnDeity()]))
    const { user } = renderWithProviders(<PublishChangesPanel />)

    // 預設勾選；檢查完成前先顯示為勾選但不能操作
    const lamp = await screen.findByRole<HTMLInputElement>('checkbox', { name: '發布「平安燈」' })
    expect(lamp.checked).toBe(true)
    await waitFor(() => expect(within(card('平安燈')).getByText('檢查通過，可以發布。')).toBeTruthy())
    expect(lamp.checked).toBe(true)
    expect(lamp.disabled).toBe(false)
    await waitFor(() => expect(within(card('中元普渡法會')).getByText('檢查通過，可以發布。')).toBeTruthy())
    expect(checkbox('中元普渡法會').checked).toBe(true)

    // 缺少必要欄位：不能勾選，寫出缺什麼，並提供「去補上」
    const priest = card('林道長')
    await waitFor(() => expect(within(priest).getByText('還不能發布，需要先處理：')).toBeTruthy())
    expect(checkbox('林道長').checked).toBe(false)
    expect(checkbox('林道長').disabled).toBe(true)
    expect(within(priest).getByText('法號')).toBeTruthy()
    expect(within(priest).getByText('：請填寫法號')).toBeTruthy()
    expect(within(priest).getByRole('link', { name: /去補上/ }).getAttribute('href')).toBe(`/admin/content/priests/${PRIEST_ID}`)

    // 新增或改了哪些欄位
    expect(within(card('平安燈')).getByText('新增（還沒上線過）')).toBeTruthy()
    await waitFor(() => expect(within(card('中元普渡法會')).getByText('改了：標題')).toBeTruthy())
    expect(within(card('平安燈')).getByRole('link', { name: /^預覽\s*「平安燈」/ }).getAttribute('target')).toBe('_blank')
    expect(within(card('平安燈')).getByRole('link', { name: /^去修改\s*「平安燈」/ }).getAttribute('href')).toBe(`/admin/content/services/${SERVICE_ID}`)

    // 下架中的內容不能在這裡默默重新上線
    expect(screen.queryByText('下架的神明')).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: /服務介紹/ })).toBeTruthy()
    expect(publishButton().textContent).toContain('發布勾選的 2 項')
    expect(publishButton().disabled).toBe(false)

    // 展開修改前後
    await user.click(within(card('中元普渡法會')).getByRole('button', { name: /查看修改前後/ }))
    expect(within(card('中元普渡法會')).getByText('中元法會')).toBeTruthy()
  })

  it('首頁引用同一批還沒上線的服務：會一起發布；取消勾選該服務後首頁不能發布並說明原因，重新勾選後恢復', async () => {
    stubFetch(contentApi([newService(), homeFeaturingService()]))
    const { user } = renderWithProviders(<PublishChangesPanel />)

    const home = await screen.findByRole<HTMLInputElement>('checkbox', { name: '發布「首頁」' })
    await waitFor(() => expect(within(card('首頁')).getByText(/會和「平安燈」一起發布/)).toBeTruthy())
    expect(home.checked).toBe(true)
    expect(home.disabled).toBe(false)
    expect(within(card('首頁')).getByText('改了：主標語、精選服務')).toBeTruthy()

    await user.click(checkbox('平安燈'))
    expect(home.checked).toBe(false)
    expect(home.disabled).toBe(true)
    expect(within(card('首頁')).getByText(/引用了還沒上線的服務「平安燈」，它這次沒有勾選/)).toBeTruthy()
    expect(publishButton().textContent).toContain('發布勾選的 0 項')
    expect(publishButton().disabled).toBe(true)

    await user.click(checkbox('平安燈'))
    expect(home.checked).toBe(true)
    expect(publishButton().textContent).toContain('發布勾選的 2 項')
  })

  it('依引用順序一次發布一筆並顯示進度；失敗的繼續下一筆，最後列出結果，成功的從清單消失、失敗的留下', async () => {
    const conflict = () => apiErrorResponse(409, 'EDIT_CONFLICT', '資料已由其他人修改，請重新讀取')
    const entries = [changedSettings(), homeFeaturingService(), newService(), changedEvent({ publishResponse: conflict })]
    const first = deferred<void>()
    let calls = 0
    let inFlight = 0
    let maxInFlight = 0
    const api = stubFetch(
      contentApi(entries, {
        publishGate: async () => {
          calls += 1
          inFlight += 1
          maxInFlight = Math.max(maxInFlight, inFlight)
          if (calls === 1) await first.promise
          else await new Promise((resolve) => setTimeout(resolve, 2))
          inFlight -= 1
        },
      }),
    )
    const { user } = renderWithProviders(<PublishChangesPanel />)
    await waitFor(() => expect(publishButton().textContent).toContain('發布勾選的 4 項'))
    await waitFor(() => expect(publishButton().disabled).toBe(false))

    await user.click(publishButton())
    // 進度（讀屏軟體會唸出）；發布中不能改勾選
    expect(await screen.findByText('正在發布第 1／4 項：「中元普渡法會」…')).toBeTruthy()
    expect(checkbox('平安燈').disabled).toBe(true)
    expect(publishButton().disabled).toBe(true)
    first.resolve()

    const summary = await screen.findByRole('heading', { name: /發布結果：成功 3 項・失敗 1 項/ })
    await waitFor(() => expect(document.activeElement).toBe(summary))
    expect(publishedKinds(api.requests)).toEqual(['EVENT', 'SERVICE', 'HOME', 'SITE_SETTINGS'])
    expect(maxInFlight).toBe(1)
    const result = summary.closest('section') as HTMLElement
    expect(within(result).getByText(/剛剛有人修改了這一項，這次沒有發布/)).toBeTruthy()
    expect(within(result).getByText(/已發布到官網：「平安燈」、「首頁」、「網站資訊與 SEO」/)).toBeTruthy()

    // 重新取得後：成功的從清單消失，失敗的留下
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: '發布「平安燈」' })).toBeNull())
    expect(screen.queryByRole('checkbox', { name: '發布「首頁」' })).toBeNull()
    expect(checkbox('中元普渡法會')).toBeTruthy()
  })

  it('被引用的服務發布失敗時，引用它的首頁略過不發布，並說明原因', async () => {
    const blocked = () =>
      jsonResponse(
        {
          error: {
            code: 'PUBLISH_BLOCKED',
            message: '發布前檢查未通過，請先處理列出的項目',
            fieldErrors: {},
            requestId: 'req-test',
            issues: [{ path: 'image', category: 'MEDIA', message: '圖片尚未處理完成' }],
          },
        },
        409,
      )
    const api = stubFetch(contentApi([newService({ publishResponse: blocked }), homeFeaturingService()]))
    const { user } = renderWithProviders(<PublishChangesPanel />)
    await waitFor(() => expect(publishButton().textContent).toContain('發布勾選的 2 項'))

    await user.click(publishButton())

    const summary = await screen.findByRole('heading', { name: /發布結果：成功 0 項・失敗 2 項/ })
    expect(publishedKinds(api.requests)).toEqual(['SERVICE'])
    const result = summary.closest('section') as HTMLElement
    expect(within(result).getByText('：圖片尚未處理完成')).toBeTruthy()
    expect(within(result).getByText(/要一起發布的「平安燈」沒有發布成功，這一項先不發布/)).toBeTruthy()
    // 兩筆都還在清單上
    await waitFor(() => expect(within(card('首頁')).getByText('這次沒有發布')).toBeTruthy())
    expect(within(card('平安燈')).getByText('發布失敗')).toBeTruthy()
  })

  it('沒有還沒發布的修改時顯示「全部已發布」', async () => {
    stubFetch(contentApi([withdrawnDeity()]))
    renderWithProviders(<PublishChangesPanel />)
    expect(await screen.findByText('全部已發布')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /發布勾選的/ })).toBeNull()
  })

  it('沒有發布權限的帳號：可以查看修改，但不檢查也不能發布', async () => {
    const api = stubFetch(contentApi([newService()]))
    renderWithProviders(<PublishChangesPanel />, { admin: generalAdmin })

    await screen.findByRole('heading', { level: 3, name: '平安燈' })
    expect(screen.getByText('這個帳號沒有發布權限：可以查看還沒發布的修改，但不能發布。')).toBeTruthy()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '發布勾選的項目' }).disabled).toBe(true)
    expect(api.requests.some((request) => request.url.includes('publish-check'))).toBe(false)
  })
})

/* ---------- 頂列按鈕 ---------- */

describe('PendingChangesButton', () => {
  it('顯示還沒發布的數量（不含下架中）；內容變更、切回視窗後更新，沒有時顯示「全部已發布」', async () => {
    const entries = [newService(), changedEvent(), withdrawnDeity()]
    const api = stubFetch(contentApi(entries))
    const { queryClient } = renderWithProviders(<PendingChangesButton />)

    const link = await screen.findByRole('link', { name: /^發布變更\s*（2 項還沒發布）$/ })
    expect(link.getAttribute('href')).toBe('/admin/publish')
    // 每種內容各一個列表請求，不做逐筆檢查
    expect(api.requests.filter((request) => request.method === 'GET').length).toBe(7)
    expect(api.requests.some((request) => request.url.includes('publish-check'))).toBe(false)

    // 在編輯頁發布或存檔：該種類的列表快取失效後數字更新
    entries[0].changed = false
    await act(() => queryClient.invalidateQueries({ queryKey: contentKeys.lists('SERVICE') }))
    expect(await screen.findByRole('link', { name: /^發布變更\s*（1 項還沒發布）$/ })).toBeTruthy()

    // 在別的分頁發布了另一筆：切回視窗時更新
    entries[1].changed = false
    act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    const calm = await screen.findByRole('link', { name: '全部已發布' })
    expect(calm.getAttribute('href')).toBe('/admin/publish')
  })
})
