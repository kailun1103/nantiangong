// @vitest-environment happy-dom
import type { components, paths } from '@nantiangong/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeityPayload } from '../../../components/admin/content/model/payloads'
import { ApiError, isForbidden } from '../../../lib/api/errors'
import { mediaKeys } from '../media/keys'
import { initialPayload } from './api'
import { ContentApiError } from './errors'
import { contentKeys } from './keys'
import {
  useContentEntryApi,
  useCreateContent,
  useDeleteContent,
  useDuplicateContent,
  usePublishFromReview,
  usePublishOrder,
  useRestoreRevision,
  useReviewQueue,
  useRevision,
  useRevisions,
} from './useContent'

/*
 * 後台內容的其他操作（useContent.ts）：新增、複製、刪除、發布排序、版本紀錄與還原、待審清單與從待審發布，
 * 以及編輯頁的下架、封存、解除封存、影響範圍與重新載入。
 * - 驗證實際送出的網址、方法與內容（apiClient 接到假的 fetch）；
 * - 成功後：哪些快取直接寫入、哪些標記為過期、哪些移除；其他種類的快取不受影響；
 * - 失敗時（版本衝突 409、權限 403、找不到 404、仍被引用、發布被擋）：丟出帶附加資訊的錯誤，快取保持原狀。
 */

type Schemas = components['schemas']

const fetchMock = vi.hoisted(() => vi.fn<(request: Request) => Promise<Response>>())

vi.mock('../../../lib/api/client', async () => {
  const { default: createClient } = await import('openapi-fetch')
  return { apiClient: createClient<paths>({ baseUrl: 'http://web.test', fetch: (request: Request) => fetchMock(request) }) }
})

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  cleanup()
  fetchMock.mockReset()
})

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

function errorBody(code: string, message: string, extra: Record<string, unknown> = {}) {
  return { error: { code, message, requestId: 'req-1', fieldErrors: {}, ...extra } }
}

const deityDraft = {
  kind: 'DEITY',
  name: '清水祖師',
  category: 'MAIN',
  description: null,
  image: null,
  statueCount: 1,
  ancestralTemple: '',
  sortOrder: 1,
} satisfies Schemas['DeityPayloadDto']

function detail(patch: Partial<Schemas['ContentEntryDetailDto']> = {}): Schemas['ContentEntryDetailDto'] {
  return {
    id: 'entry-1',
    kind: 'DEITY',
    key: null,
    slug: 'qingshui',
    slugEditable: true,
    singleton: false,
    title: '清水祖師',
    draftVersion: 6,
    draft: deityDraft,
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
    ...patch,
  }
}

function listItem(id: string, patch: Partial<Schemas['ContentListItemDto']> = {}): Schemas['ContentListItemDto'] {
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
    ...patch,
  }
}

function revisionItem(id: string, revisionNo: number, patch: Partial<Schemas['ContentRevisionListItemDto']> = {}): Schemas['ContentRevisionListItemDto'] {
  return {
    id,
    revisionNo,
    source: 'PUBLISH',
    createdBy: { id: 'u-1', displayName: '王主管' },
    createdAt: '2026-12-01T00:00:00.000Z',
    isPublished: false,
    title: '清水祖師',
    ...patch,
  }
}

/**
 * 建立 QueryClient 並放入各種快取（假資料），之後檢查哪些被更新、標記過期或移除。
 * 「其他種類」的快取用來確認變更不會波及無關的內容。
 */
function createClient({ seed = true }: { seed?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const keys = {
    detail: contentKeys.detail('DEITY', 'entry-1'),
    otherDetail: contentKeys.detail('DEITY', 'entry-2'),
    list: contentKeys.list('DEITY', { page: 1 }),
    review: contentKeys.review,
    options: contentKeys.options('DEITY', ''),
    revisions: [...contentKeys.revisions('DEITY', 'entry-1'), 1, 20],
    revision: contentKeys.revision('DEITY', 'entry-1', 'rev-1'),
    media: mediaKeys.detail('media-1'),
    otherKind: contentKeys.list('EVENT', {}),
    otherKindDetail: contentKeys.detail('EVENT', 'event-1'),
  }
  if (seed) for (const key of Object.values(keys)) queryClient.setQueryData(key, { cached: true })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children)
  const invalidated = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated
  return { queryClient, keys, wrapper, invalidated }
}

/** mutateAsync 失敗時回傳錯誤（成功時回傳 undefined） */
async function failure(run: () => Promise<unknown>): Promise<unknown> {
  let caught: unknown
  await act(async () => {
    caught = await run().then(
      () => undefined,
      (error: unknown) => error,
    )
  })
  return caught
}

describe('useCreateContent（新增草稿）', () => {
  it('成功：送出網址代稱與 payload，新內容直接放進詳細快取；同種類的列表、待審、引用選單標記過期，其他種類不動', async () => {
    respond(201, { data: detail({ id: 'new-1', slug: 'mazu', title: '天上聖母', draftVersion: 1 }) })
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useCreateContent('DEITY'), { wrapper })

    const payload: DeityPayload = initialPayload('DEITY', { name: '天上聖母' })
    await act(async () => {
      await hook.result.current.mutateAsync({ slug: 'mazu', payload })
    })

    expect(lastRequest().method).toBe('POST')
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY')
    expect(await lastBody()).toEqual({ slug: 'mazu', payload })
    expect(queryClient.getQueryData(contentKeys.detail('DEITY', 'new-1'))).toMatchObject({ id: 'new-1', title: '天上聖母', draftVersion: 1 })
    expect(invalidated(keys.list)).toBe(true)
    expect(invalidated(keys.review)).toBe(true)
    expect(invalidated(keys.options)).toBe(true)
    expect(invalidated(keys.otherKind)).toBe(false)
    // 新增不影響既有那一筆的詳細資料與媒體庫
    expect(invalidated(keys.detail)).toBe(false)
    expect(invalidated(keys.media)).toBe(false)
  })

  it('欄位錯誤（422）：丟出攤平後的欄位錯誤，快取不變', async () => {
    respond(
      422,
      errorBody('VALIDATION_FAILED', '資料有誤', {
        fieldErrors: { slug: ['網址代稱已被使用'], payload: { name: ['請填寫名稱'] } },
      }),
    )
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useCreateContent('DEITY'), { wrapper })

    const error = await failure(() => hook.result.current.mutateAsync({ slug: 'taken', payload: initialPayload('DEITY', {}) }))

    expect(error).toBeInstanceOf(ContentApiError)
    expect(error).toMatchObject({ status: 422, code: 'VALIDATION_FAILED', fieldErrors: { slug: '網址代稱已被使用', 'payload.name': '請填寫名稱' } })
    expect(invalidated(keys.list)).toBe(false)
    expect(queryClient.getQueryCache().findAll({ queryKey: ['content', 'DEITY', 'detail'] })).toHaveLength(2)
  })

  it('沒有權限（403）：錯誤可由畫面辨識為權限不足，快取不變', async () => {
    respond(403, errorBody('FORBIDDEN', '沒有權限'))
    const { keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useCreateContent('DEITY'), { wrapper })

    const error = await failure(() => hook.result.current.mutateAsync({ payload: initialPayload('DEITY', {}) }))

    expect(isForbidden(error)).toBe(true)
    expect(invalidated(keys.list)).toBe(false)
    expect(invalidated(keys.review)).toBe(false)
  })
})

describe('useDuplicateContent（複製為新草稿）', () => {
  it('成功：對原內容送出複製請求（不帶內容），複本放進自己的詳細快取，原內容的快取不變', async () => {
    respond(201, { data: detail({ id: 'copy-1', slug: null, title: '清水祖師（複本）', draftVersion: 1 }) })
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useDuplicateContent('DEITY'), { wrapper })

    let copyId: string | undefined
    await act(async () => {
      copyId = (await hook.result.current.mutateAsync('entry-1')).id
    })

    expect(copyId).toBe('copy-1')
    expect(lastRequest().method).toBe('POST')
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/duplicate')
    expect(await lastRequest().text()).toBe('')
    expect(queryClient.getQueryData(contentKeys.detail('DEITY', 'copy-1'))).toMatchObject({ id: 'copy-1', title: '清水祖師（複本）' })
    expect(queryClient.getQueryData(keys.detail)).toEqual({ cached: true })
    expect(invalidated(keys.detail)).toBe(false)
    expect(invalidated(keys.list)).toBe(true)
    expect(invalidated(keys.otherKind)).toBe(false)
  })

  it('原內容已不存在（404）：丟出錯誤，列表不重新取得', async () => {
    respond(404, errorBody('NOT_FOUND', '找不到此內容'))
    const { keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useDuplicateContent('DEITY'), { wrapper })

    const error = await failure(() => hook.result.current.mutateAsync('gone'))

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 404, message: '找不到此內容' })
    expect(invalidated(keys.list)).toBe(false)
  })
})

describe('useDeleteContent（永久刪除）', () => {
  it('成功（204）：移除這一筆的詳細與版本快取（不重新取得，只會 404），列表、待審與媒體庫標記過期', async () => {
    respond(204)
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useDeleteContent('DEITY'), { wrapper })

    await act(async () => {
      await hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6 })
    })

    const url = new URL(lastRequest().url)
    expect(lastRequest().method).toBe('DELETE')
    expect(url.pathname).toBe('/api/v1/admin/content/DEITY/entry-1')
    expect(url.searchParams.get('expectedVersion')).toBe('6')

    expect(queryClient.getQueryState(keys.detail)).toBeUndefined()
    expect(queryClient.getQueryState(keys.revisions)).toBeUndefined()
    expect(queryClient.getQueryState(keys.revision)).toBeUndefined()
    // 同種類的其他內容只標記過期，不移除
    expect(queryClient.getQueryData(keys.otherDetail)).toEqual({ cached: true })
    expect(invalidated(keys.list)).toBe(true)
    expect(invalidated(keys.review)).toBe(true)
    expect(invalidated(keys.options)).toBe(true)
    // 被刪除的內容用到的照片少了使用位置
    expect(invalidated(keys.media)).toBe(true)
    expect(invalidated(keys.otherKind)).toBe(false)
  })

  it('版本衝突（409 EDIT_CONFLICT）：錯誤保留伺服器最新資料，快取全部保留', async () => {
    const current = detail({ draftVersion: 9 })
    respond(409, errorBody('EDIT_CONFLICT', '已被其他人更新', { current }))
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useDeleteContent('DEITY'), { wrapper })

    const error = await failure(() => hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6 }))

    expect(error).toBeInstanceOf(ContentApiError)
    expect(error).toMatchObject({ status: 409, code: 'EDIT_CONFLICT', current })
    expect(queryClient.getQueryData(keys.detail)).toEqual({ cached: true })
    expect(queryClient.getQueryState(keys.revisions)).toBeDefined()
    expect(invalidated(keys.list)).toBe(false)
    expect(invalidated(keys.media)).toBe(false)
  })

  it('仍被公開內容引用（409 CONTENT_IN_USE）：錯誤帶出引用來源，格式不符的來源略過', async () => {
    respond(
      409,
      errorBody('CONTENT_IN_USE', '仍被引用', {
        references: [
          { entryId: 'home-1', kind: 'HOME', title: '首頁', fieldPath: 'featuredPriestIds.0', label: '首頁的精選道長' },
          { entryId: 'bad', kind: 'UNKNOWN', title: 'x', fieldPath: 'x', label: 'x' },
        ],
      }),
    )
    const { queryClient, keys, wrapper } = createClient()
    const hook = renderHook(() => useDeleteContent('DEITY'), { wrapper })

    const error = await failure(() => hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6 }))

    expect(error).toBeInstanceOf(ContentApiError)
    expect((error as ContentApiError).references).toEqual([
      { entryId: 'home-1', kind: 'HOME', title: '首頁', fieldPath: 'featuredPriestIds.0', label: '首頁的精選道長' },
    ])
    expect(queryClient.getQueryData(keys.detail)).toEqual({ cached: true })
  })

  it('沒有權限（403，一般管理員）：不刪除任何快取', async () => {
    respond(403, errorBody('FORBIDDEN', '只有主管可以刪除'))
    const { queryClient, keys, wrapper } = createClient()
    const hook = renderHook(() => useDeleteContent('DEITY'), { wrapper })

    const error = await failure(() => hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6 }))

    expect(isForbidden(error)).toBe(true)
    expect(queryClient.getQueryData(keys.detail)).toEqual({ cached: true })
    expect(queryClient.getQueryState(keys.revision)).toBeDefined()
  })
})

describe('usePublishOrder（發布排序）', () => {
  it('依畫面上的新順序送出每筆的 id 與版本；回傳筆數與新順序；同種類所有快取（含詳細）過期，其他種類不動', async () => {
    respond(200, {
      data: { publishedCount: 1, draftOnlyCount: 1, items: [listItem('s-2', { sortOrder: 0 }), listItem('s-1', { sortOrder: 1, published: false })] },
    })
    const { queryClient, wrapper, invalidated, keys } = createClient()
    const serviceKeys = { list: contentKeys.list('SERVICE', {}), detail: contentKeys.detail('SERVICE', 's-1') }
    for (const key of Object.values(serviceKeys)) queryClient.setQueryData(key, { cached: true })
    const hook = renderHook(() => usePublishOrder('SERVICE'), { wrapper })

    let result: Awaited<ReturnType<typeof hook.result.current.mutateAsync>> | undefined
    await act(async () => {
      result = await hook.result.current.mutateAsync([
        { id: 's-2', expectedVersion: 3 },
        { id: 's-1', expectedVersion: 7 },
      ])
    })

    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/SERVICE/publish-order')
    expect(await lastBody()).toEqual({
      items: [
        { id: 's-2', expectedVersion: 3 },
        { id: 's-1', expectedVersion: 7 },
      ],
    })
    expect(result?.publishedCount).toBe(1)
    expect(result?.draftOnlyCount).toBe(1)
    expect(result?.items.map((item) => [item.id, item.apiKind, item.status.published])).toEqual([
      ['s-2', 'SERVICE', true],
      ['s-1', 'SERVICE', false],
    ])
    // 每筆的版本都前進了，詳細快取也要重新取得
    expect(invalidated(serviceKeys.list)).toBe(true)
    expect(invalidated(serviceKeys.detail)).toBe(true)
    expect(invalidated(keys.review)).toBe(true)
    expect(invalidated(keys.list)).toBe(false)
    expect(invalidated(keys.otherKind)).toBe(false)
  })

  it('其中一筆已被修改（409 EDIT_CONFLICT）：丟出錯誤，快取不變', async () => {
    respond(409, errorBody('EDIT_CONFLICT', '有項目已被其他人更新'))
    const { queryClient, wrapper, invalidated } = createClient()
    queryClient.setQueryData(contentKeys.list('SERVICE', {}), { cached: true })
    const hook = renderHook(() => usePublishOrder('SERVICE'), { wrapper })

    const error = await failure(() => hook.result.current.mutateAsync([{ id: 's-1', expectedVersion: 1 }]))

    expect(error).toMatchObject({ status: 409, code: 'EDIT_CONFLICT' })
    expect(invalidated(contentKeys.list('SERVICE', {}))).toBe(false)
  })
})

describe('版本紀錄與還原', () => {
  it('useRevisions：帶頁碼與每頁筆數，轉成畫面使用的版本列表', async () => {
    respond(200, {
      data: [revisionItem('rev-2', 2, { isPublished: true }), revisionItem('rev-1', 1, { source: 'SEED', createdBy: null })],
      meta: { page: 2, pageSize: 20, total: 22 },
    })
    const { wrapper } = createClient()
    const hook = renderHook(() => useRevisions('DEITY', 'entry-1', 2), { wrapper })

    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true))
    const url = new URL(lastRequest().url)
    expect(url.pathname).toBe('/api/v1/admin/content/DEITY/entry-1/revisions')
    expect(Object.fromEntries(url.searchParams)).toEqual({ page: '2', pageSize: '20' })
    expect(hook.result.current.data).toEqual({
      items: [
        { id: 'rev-2', revisionNo: 2, source: 'PUBLISH', createdByName: '王主管', createdAt: '2026-12-01T00:00:00.000Z', isPublished: true, title: '清水祖師' },
        { id: 'rev-1', revisionNo: 1, source: 'SEED', createdByName: null, createdAt: '2026-12-01T00:00:00.000Z', isPublished: false, title: '清水祖師' },
      ],
      page: 2,
      pageSize: 20,
      total: 22,
    })
  })

  it('useRevisions／useRevision：內容 id 或版本 id 還沒有時不送出請求', () => {
    const { wrapper } = createClient()
    const list = renderHook(() => useRevisions('DEITY', undefined, 1), { wrapper })
    const one = renderHook(() => useRevision('DEITY', 'entry-1', null), { wrapper })

    expect(list.result.current.fetchStatus).toBe('idle')
    expect(one.result.current.fetchStatus).toBe('idle')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('useRevision：讀取單一版本的完整內容（payload 補齊空值）', async () => {
    respond(200, { data: { ...revisionItem('rev-5', 5), payload: { kind: 'DEITY', name: '清水祖師' } } })
    const { wrapper } = createClient()
    const hook = renderHook(() => useRevision('DEITY', 'entry-1', 'rev-5'), { wrapper })

    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true))
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/revisions/rev-5')
    expect(hook.result.current.data).toMatchObject({ id: 'rev-5', revisionNo: 5, payload: { kind: 'DEITY', name: '清水祖師', category: 'MAIN', image: null } })
  })

  it('useRevision：保留版本不會改變，已讀過的版本直接用快取，不再請求', () => {
    const { wrapper } = createClient()
    const hook = renderHook(() => useRevision('DEITY', 'entry-1', 'rev-1'), { wrapper })

    expect(hook.result.current.data).toEqual({ cached: true })
    expect(hook.result.current.fetchStatus).toBe('idle')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('useRestoreRevision：送出版本 id 與畫面上的草稿版本；新草稿寫入快取，版本列表與列表過期', async () => {
    respond(200, { data: detail({ draftVersion: 7, title: '清水祖師（舊版）' }) })
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useRestoreRevision('DEITY', 'entry-1'), { wrapper })

    await act(async () => {
      await hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6, revisionId: 'rev-1' })
    })

    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/restore')
    expect(await lastBody()).toEqual({ expectedVersion: 6, revisionId: 'rev-1' })
    expect(queryClient.getQueryData(keys.detail)).toMatchObject({ draftVersion: 7, title: '清水祖師（舊版）' })
    expect(invalidated(keys.revisions)).toBe(true)
    expect(invalidated(keys.list)).toBe(true)
    expect(invalidated(keys.otherKind)).toBe(false)
  })

  it('useRestoreRevision：單筆內容以 singleton 載入時，同時更新 singleton 與實際 id 的快取', async () => {
    const home = detail({ id: 'home-uuid', kind: 'HOME', slug: null, singleton: true, title: '首頁', draft: initialPayload('HOME', {}), draftVersion: 4 })
    respond(200, { data: home })
    const { queryClient, wrapper } = createClient()
    const hook = renderHook(() => useRestoreRevision('HOME', 'singleton'), { wrapper })

    await act(async () => {
      await hook.result.current.mutateAsync({ id: 'home-uuid', expectedVersion: 3, revisionId: 'rev-9' })
    })

    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/HOME/home-uuid/restore')
    expect(queryClient.getQueryData(contentKeys.detail('HOME', 'singleton'))).toMatchObject({ id: 'home-uuid', draftVersion: 4 })
    expect(queryClient.getQueryData(contentKeys.detail('HOME', 'home-uuid'))).toMatchObject({ id: 'home-uuid', draftVersion: 4 })
  })

  it('useRestoreRevision：草稿已被修改（409）時不覆寫快取；沒有權限（403）時同樣保留', async () => {
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => useRestoreRevision('DEITY', 'entry-1'), { wrapper })

    respond(409, errorBody('EDIT_CONFLICT', '已被其他人更新', { current: detail({ draftVersion: 8 }) }))
    const conflict = await failure(() => hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6, revisionId: 'rev-1' }))
    expect(conflict).toMatchObject({ code: 'EDIT_CONFLICT', current: { draftVersion: 8 } })

    respond(403, errorBody('FORBIDDEN', '只有主管可以還原'))
    const forbidden = await failure(() => hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6, revisionId: 'rev-1' }))
    expect(isForbidden(forbidden)).toBe(true)

    expect(queryClient.getQueryData(keys.detail)).toEqual({ cached: true })
    expect(invalidated(keys.revisions)).toBe(false)
  })
})

describe('待審清單與從待審發布', () => {
  it('useReviewQueue：七種內容都查送審中的項目，合併後依最後編輯時間由舊到新排列', async () => {
    const byKind: Record<string, Schemas['ContentListItemDto'][]> = {
      EVENT: [listItem('event-new', { kind: 'EVENT', reviewPending: true, updatedAt: '2026-12-05T00:00:00.000Z' })],
      // 有 lastEditedAt 時以它為準（updatedAt 可能因排序等系統動作而變新）
      DEITY: [
        listItem('deity-old', {
          kind: 'DEITY',
          reviewPending: true,
          updatedAt: '2026-12-09T00:00:00.000Z',
          lastEditedAt: '2026-12-02T00:00:00.000Z',
          lastEditedBy: { id: 'u-2', displayName: '李管理員' },
        }),
      ],
      HOME: [listItem('home-mid', { kind: 'HOME', reviewPending: true, updatedAt: '2026-12-03T00:00:00.000Z' })],
    }
    fetchMock.mockImplementation((request) => {
      const kind = new URL(request.url).pathname.split('/').at(-1) ?? ''
      const items = byKind[kind] ?? []
      return Promise.resolve(json(200, { data: items, meta: { page: 1, pageSize: 100, total: items.length } }))
    })
    const { wrapper } = createClient({ seed: false })
    const hook = renderHook(() => useReviewQueue(), { wrapper })

    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true))
    const urls = requests().map((request) => new URL(request.url))
    expect(urls.map((url) => url.pathname.split('/').at(-1)).sort()).toEqual(['DEITY', 'EVENT', 'HOME', 'PRIEST', 'SERVICE', 'SITE_SETTINGS', 'TEMPLE'])
    for (const url of urls) {
      expect(Object.fromEntries(url.searchParams)).toEqual({ pendingReview: 'true', sort: 'updatedAt', order: 'asc', page: '1', pageSize: '100' })
    }
    expect(hook.result.current.data?.map((item) => [item.id, item.kind, item.updatedByName])).toEqual([
      ['deity-old', 'deities', '李管理員'],
      ['home-mid', 'home', null],
      ['event-new', 'events', null],
    ])
  })

  it('useReviewQueue：每種內容最多讀 2 頁，不會因大量待審而無限請求', async () => {
    fetchMock.mockImplementation((request) => {
      const url = new URL(request.url)
      const kind = url.pathname.split('/').at(-1) ?? ''
      const page = Number(url.searchParams.get('page'))
      if (kind !== 'EVENT') return Promise.resolve(json(200, { data: [], meta: { page, pageSize: 100, total: 0 } }))
      const items = Array.from({ length: 100 }, (_, i) => listItem(`e-${page}-${i}`, { kind: 'EVENT', reviewPending: true }))
      return Promise.resolve(json(200, { data: items, meta: { page, pageSize: 100, total: 450 } }))
    })
    const { wrapper } = createClient({ seed: false })
    const hook = renderHook(() => useReviewQueue(), { wrapper })

    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true))
    expect(requests().filter((request) => new URL(request.url).pathname.endsWith('/EVENT'))).toHaveLength(2)
    expect(hook.result.current.data).toHaveLength(200)
  })

  it('useReviewQueue：任一種內容讀取失敗（例如 403）時整個清單顯示錯誤，不顯示不完整的清單', async () => {
    fetchMock.mockImplementation((request) => {
      if (new URL(request.url).pathname.endsWith('/PRIEST')) return Promise.resolve(json(403, errorBody('FORBIDDEN', '沒有權限')))
      return Promise.resolve(json(200, { data: [listItem('x', { reviewPending: true })], meta: { page: 1, pageSize: 100, total: 1 } }))
    })
    const { wrapper } = createClient({ seed: false })
    const hook = renderHook(() => useReviewQueue(), { wrapper })

    await waitFor(() => expect(hook.result.current.isError).toBe(true))
    expect(isForbidden(hook.result.current.error)).toBe(true)
    expect(hook.result.current.data).toBeUndefined()
  })

  it('usePublishFromReview：以送審時的草稿版本發布；發布後的內容放進詳細快取，所有內容快取（含其他種類）過期', async () => {
    respond(200, {
      data: {
        status: 'PUBLISHED',
        message: '已發布',
        revisionNo: 3,
        entry: detail({
          hasUnpublishedChanges: false,
          firstPublishedAt: '2026-12-12T00:00:00.000Z',
          published: { revisionId: 'rev-3', revisionNo: 3, publishedAt: '2026-12-12T00:00:00.000Z', payload: deityDraft },
        }),
      },
    })
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => usePublishFromReview('DEITY'), { wrapper })

    let outcome: Awaited<ReturnType<typeof hook.result.current.mutateAsync>> | undefined
    await act(async () => {
      outcome = await hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6 })
    })

    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/publish')
    expect(await lastBody()).toEqual({ expectedVersion: 6 })
    expect(outcome).toMatchObject({ unchanged: false, message: '已發布' })
    expect(queryClient.getQueryData(keys.detail)).toMatchObject({ id: 'entry-1', status: { published: true, publishedRevisionNo: 3 } })
    expect(invalidated(keys.review)).toBe(true)
    expect(invalidated(keys.otherKind)).toBe(true)
    expect(invalidated(keys.otherKindDetail)).toBe(true)
  })

  it('usePublishFromReview：送審後草稿又被修改（409 EDIT_CONFLICT）時不發布，快取不變', async () => {
    respond(409, errorBody('EDIT_CONFLICT', '草稿已更新，請重新確認', { current: detail({ draftVersion: 9 }) }))
    const { queryClient, keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => usePublishFromReview('DEITY'), { wrapper })

    const error = await failure(() => hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6 }))

    expect(error).toMatchObject({ status: 409, code: 'EDIT_CONFLICT', current: { draftVersion: 9 } })
    expect(queryClient.getQueryData(keys.detail)).toEqual({ cached: true })
    expect(invalidated(keys.review)).toBe(false)
    expect(invalidated(keys.otherKind)).toBe(false)
  })

  it('usePublishFromReview：發布被擋（PUBLISH_BLOCKED）時錯誤帶出問題清單；一般管理員（403）不能發布', async () => {
    const { keys, wrapper, invalidated } = createClient()
    const hook = renderHook(() => usePublishFromReview('DEITY'), { wrapper })

    respond(409, errorBody('PUBLISH_BLOCKED', '尚有問題', { issues: [{ path: 'name', category: 'MISSING', message: '請填寫名稱' }, { bad: true }] }))
    const blocked = await failure(() => hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6 }))
    expect(blocked).toBeInstanceOf(ContentApiError)
    expect((blocked as ContentApiError).issues).toEqual([{ path: 'name', category: 'MISSING', message: '請填寫名稱' }])

    respond(403, errorBody('FORBIDDEN', '只有主管可以發布'))
    const forbidden = await failure(() => hook.result.current.mutateAsync({ id: 'entry-1', expectedVersion: 6 }))
    expect(isForbidden(forbidden)).toBe(true)

    expect(invalidated(keys.review)).toBe(false)
  })
})

describe('useContentEntryApi（編輯頁的下架、封存、解除封存、影響範圍、重新載入）', () => {
  function setupEntryApi() {
    const client = createClient()
    const hook = renderHook(() => useContentEntryApi('DEITY', 'entry-1', { id: 'entry-1', slugEditable: true, singleton: false }, { name: '神明名稱' }), {
      wrapper: client.wrapper,
    })
    return { ...client, hook }
  }

  it('下架：送出原因與確認的預約數，成功後更新快取並讓列表過期', async () => {
    respond(200, { data: detail({ draftVersion: 7 }) })
    const { queryClient, keys, hook, invalidated } = setupEntryApi()

    await act(async () => {
      await hook.result.current.unpublish(6, '資料更新中', 2)
    })

    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/unpublish')
    expect(await lastBody()).toEqual({ expectedVersion: 6, reason: '資料更新中', confirmedActiveAppointments: 2 })
    expect(queryClient.getQueryData(keys.detail)).toMatchObject({ draftVersion: 7 })
    expect(invalidated(keys.list)).toBe(true)
  })

  it('封存與解除封存：各自送到對應網址並更新封存狀態', async () => {
    const { queryClient, keys, hook } = setupEntryApi()

    respond(200, { data: detail({ draftVersion: 7, archivedAt: '2026-12-12T00:00:00.000Z' }) })
    await act(async () => {
      await hook.result.current.archive(6, '', null)
    })
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/archive')
    expect(await lastBody()).toEqual({ expectedVersion: 6 })
    expect(queryClient.getQueryData(keys.detail)).toMatchObject({ status: { archived: true } })

    respond(200, { data: detail({ draftVersion: 8, archivedAt: null }) })
    await act(async () => {
      await hook.result.current.unarchive(7)
    })
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/unarchive')
    expect(await lastBody()).toEqual({ expectedVersion: 7 })
    expect(queryClient.getQueryData(keys.detail)).toMatchObject({ draftVersion: 8, status: { archived: false } })
  })

  it('下架時版本衝突：丟出 EDIT_CONFLICT，快取保持原本的資料', async () => {
    respond(409, errorBody('EDIT_CONFLICT', '已被其他人更新', { current: detail({ draftVersion: 9 }) }))
    const { queryClient, keys, hook, invalidated } = setupEntryApi()

    const error = await failure(() => hook.result.current.unpublish(6, '停辦', null))

    expect(error).toMatchObject({ code: 'EDIT_CONFLICT', current: { draftVersion: 9 } })
    expect(queryClient.getQueryData(keys.detail)).toEqual({ cached: true })
    expect(invalidated(keys.list)).toBe(false)
  })

  it('影響範圍：每次重新查詢，引用來源轉成可點的編輯頁連結', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        json(200, {
          data: {
            futureActiveAppointments: 3,
            publicReferences: [{ entryId: 'home-uuid', kind: 'HOME', title: '首頁', fieldPath: 'featuredPriestIds.0', label: '首頁的精選道長' }],
          },
        }),
      ),
    )
    const { hook } = setupEntryApi()

    let impact: Awaited<ReturnType<typeof hook.result.current.impact>> | undefined
    await act(async () => {
      impact = await hook.result.current.impact()
      await hook.result.current.impact()
    })

    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/impact')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(impact).toEqual({ futureActiveAppointments: 3, references: [{ label: '首頁的精選道長', title: '首頁', href: '/admin/content/home' }] })
  })

  it('重新載入（fetchLatest）：即使快取還新，也向伺服器取最新資料並更新快取', async () => {
    respond(200, { data: detail({ draftVersion: 10, title: '清水祖師（他人修改）' }) })
    const { queryClient, keys, hook } = setupEntryApi()

    let latest: Awaited<ReturnType<typeof hook.result.current.fetchLatest>> | undefined
    await act(async () => {
      latest = await hook.result.current.fetchLatest()
    })

    expect(lastRequest().method).toBe('GET')
    expect(new URL(lastRequest().url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1')
    expect(latest).toMatchObject({ draftVersion: 10 })
    expect(queryClient.getQueryData(keys.detail)).toMatchObject({ draftVersion: 10, title: '清水祖師（他人修改）' })
  })
})
