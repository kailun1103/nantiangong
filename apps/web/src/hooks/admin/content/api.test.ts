import type { components, paths } from '@nantiangong/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeityPayload } from '../../../components/admin/content/model/payloads'
import {
  archiveContent,
  createContent,
  deleteContent,
  fetchAllContent,
  initialPayload,
  publishContent,
  saveContentDraft,
  unpublishContent,
} from './api'
import { ContentApiError } from './errors'

/*
 * 內容 API 的請求：
 * - 取得全部（排序對話框、引用選單）會逐頁讀到最後一頁，但有頁數上限；
 * - 儲存草稿、發布、下架、封存都帶 expectedVersion（避免覆寫別人的修改）；
 * - 選填文字空白時不送，網址代稱只在允許修改時送出。
 * 瀏覽器 API client 以同一套 openapi-fetch 建立、接到假的 fetch，驗證實際送出的請求。
 */

type Schemas = components['schemas']

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())

vi.mock('../../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return { apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }) }
})

afterEach(() => {
  fetchMock.mockReset()
})

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function respond(status: number, body?: unknown) {
  fetchMock.mockImplementation(() => Promise.resolve(body === undefined ? new Response(null, { status }) : json(status, body)))
}

function requests(): Request[] {
  return fetchMock.mock.calls.map(([request]) => request)
}

function lastRequest(): Request {
  const request = requests().at(-1)
  if (!request) throw new Error('沒有送出請求')
  return request
}

async function lastBody(): Promise<unknown> {
  return JSON.parse(await lastRequest().text())
}

const deity = {
  kind: 'DEITY',
  name: '清水祖師',
  category: 'MAIN',
  description: null,
  image: null,
  statueCount: 1,
  ancestralTemple: '',
  sortOrder: 1,
} satisfies Schemas['DeityPayloadDto']

const detail: Schemas['ContentEntryDetailDto'] = {
  id: 'entry-1',
  kind: 'DEITY',
  key: null,
  slug: 'qingshui',
  slugEditable: true,
  singleton: false,
  title: '清水祖師',
  draftVersion: 5,
  draft: deity,
  published: null,
  hasUnpublishedChanges: true,
  review: null,
  archivedAt: null,
  firstPublishedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  lastEditedBy: null,
  lastEditedAt: null,
  booking: null,
}

function listItem(id: string): Schemas['ContentListItemDto'] {
  return {
    id,
    kind: 'SERVICE',
    key: null,
    slug: id,
    title: id,
    category: null,
    date: null,
    sortOrder: 0,
    publishedSortOrder: 0,
    published: true,
    publishedRevisionNo: 1,
    hasUnpublishedChanges: false,
    reviewPending: false,
    archivedAt: null,
    firstPublishedAt: '2026-11-01T00:00:00.000Z',
    draftVersion: 1,
    updatedAt: '2026-11-01T00:00:00.000Z',
    lastEditedBy: null,
    lastEditedAt: null,
  }
}

describe('fetchAllContent（取得全部）', () => {
  it('每頁 100 筆逐頁讀取，讀完最後一頁就停', async () => {
    fetchMock.mockImplementation((request) => {
      const page = Number(new URL(request.url).searchParams.get('page'))
      const items = page === 1 ? Array.from({ length: 100 }, (_, i) => listItem(`s${i}`)) : [listItem('s100')]
      return Promise.resolve(json(200, { data: items, meta: { page, pageSize: 100, total: 101 } }))
    })
    const items = await fetchAllContent('SERVICE', { sort: 'order', order: 'asc' })

    expect(items).toHaveLength(101)
    expect(requests()).toHaveLength(2)
    const url = new URL(lastRequest().url)
    expect(url.pathname).toBe('/api/v1/admin/content/SERVICE')
    expect(Object.fromEntries(url.searchParams)).toEqual({ sort: 'order', order: 'asc', page: '2', pageSize: '100' })
  })

  it('只有一頁時只請求一次', async () => {
    respond(200, { data: [listItem('only')], meta: { page: 1, pageSize: 100, total: 1 } })
    expect(await fetchAllContent('SERVICE', {})).toHaveLength(1)
    expect(requests()).toHaveLength(1)
  })

  it('超過頁數上限時停止，不會無限請求', async () => {
    fetchMock.mockImplementation((request) => {
      const page = Number(new URL(request.url).searchParams.get('page'))
      return Promise.resolve(json(200, { data: [listItem(`p${page}`)], meta: { page, pageSize: 100, total: 10_000 } }))
    })
    expect(await fetchAllContent('SERVICE', {}, undefined, 3)).toHaveLength(3)
    expect(requests()).toHaveLength(3)
  })
})

describe('新增與儲存草稿', () => {
  it('新增：沒有填網址代稱時不送（由系統產生）', async () => {
    respond(201, { data: detail })
    await createContent('DEITY', { slug: '', payload: deity as DeityPayload })
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY')
    expect(await lastBody()).toEqual({ payload: deity })

    await createContent('DEITY', { slug: 'qingshui', payload: deity as DeityPayload })
    expect(await lastBody()).toEqual({ slug: 'qingshui', payload: deity })
  })

  it('initialPayload：新增時其餘欄位補上空值，表單拿到完整形狀', () => {
    expect(initialPayload('DEITY', { name: '新神明', category: 'COMPANION' })).toEqual({
      kind: 'DEITY',
      name: '新神明',
      category: 'COMPANION',
      description: null,
      image: null,
      statueCount: null,
      ancestralTemple: '',
      sortOrder: 0,
    })
  })

  it('儲存草稿：帶 expectedVersion 與 checkpoint；只有允許修改時才送網址代稱', async () => {
    respond(200, { data: detail })
    const request = { payload: { slug: 'new-slug', payload: deity as DeityPayload }, expectedVersion: 5, checkpoint: true }

    await saveContentDraft('DEITY', 'entry-1', request, { sendSlug: true })
    expect(lastRequest().method).toBe('PUT')
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/draft')
    expect(await lastBody()).toEqual({ expectedVersion: 5, payload: deity, slug: 'new-slug', checkpoint: true })

    await saveContentDraft('DEITY', 'entry-1', { ...request, checkpoint: false }, { sendSlug: false })
    expect(await lastBody()).toEqual({ expectedVersion: 5, payload: deity, checkpoint: false })
  })

  it('版本衝突時丟出保留伺服器最新資料的 ContentApiError', async () => {
    respond(409, { error: { code: 'EDIT_CONFLICT', message: '已被更新', requestId: 'r-1', fieldErrors: {}, current: detail } })
    const error: unknown = await saveContentDraft(
      'DEITY',
      'entry-1',
      { payload: { slug: '', payload: deity as DeityPayload }, expectedVersion: 4, checkpoint: false },
      { sendSlug: false },
    ).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ContentApiError)
    expect(error).toMatchObject({ code: 'EDIT_CONFLICT', current: detail })
  })
})

describe('發布、下架、封存與刪除', () => {
  it('發布：內容與公開版本相同時標示為未變更', async () => {
    respond(200, { data: { status: 'UNCHANGED', message: '內容與公開版本相同', revisionNo: 3, entry: detail } })
    const result = await publishContent('DEITY', 'entry-1', 5)
    expect(await lastBody()).toEqual({ expectedVersion: 5 })
    expect(result).toMatchObject({ unchanged: true, message: '內容與公開版本相同' })
    expect(result.entry.id).toBe('entry-1')

    respond(200, { data: { status: 'PUBLISHED', message: '已發布', revisionNo: 4, entry: detail } })
    expect((await publishContent('DEITY', 'entry-1', 5)).unchanged).toBe(false)
  })

  it('下架：原因必送；沒有需要確認的有效預約時不送確認數', async () => {
    respond(200, { data: detail })
    await unpublishContent('DEITY', 'entry-1', { expectedVersion: 5, reason: '資料更新中', confirmedActiveAppointments: null })
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/unpublish')
    expect(await lastBody()).toEqual({ expectedVersion: 5, reason: '資料更新中' })

    await unpublishContent('DEITY', 'entry-1', { expectedVersion: 5, reason: '停辦', confirmedActiveAppointments: 2 })
    expect(await lastBody()).toEqual({ expectedVersion: 5, reason: '停辦', confirmedActiveAppointments: 2 })
  })

  it('封存：原因為選填，空白時不送', async () => {
    respond(200, { data: detail })
    await archiveContent('DEITY', 'entry-1', { expectedVersion: 6, reason: '', confirmedActiveAppointments: null })
    expect(await lastBody()).toEqual({ expectedVersion: 6 })
  })

  it('刪除：以查詢參數帶 expectedVersion，成功回 204', async () => {
    respond(204)
    await expect(deleteContent('EVENT', 'entry-9', 2)).resolves.toBeUndefined()
    const url = new URL(lastRequest().url)
    expect(lastRequest().method).toBe('DELETE')
    expect(url.pathname).toBe('/api/v1/admin/content/EVENT/entry-9')
    expect(url.searchParams.get('expectedVersion')).toBe('2')
  })

  it('回應的內容種類不符時視為契約錯誤', async () => {
    respond(200, { data: detail })
    await expect(unpublishContent('EVENT', 'entry-1', { expectedVersion: 5, reason: 'x', confirmedActiveAppointments: null })).rejects.toThrow(
      '內容種類不符',
    )
  })
})
