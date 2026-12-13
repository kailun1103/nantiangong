// @vitest-environment happy-dom
import type { components, paths } from '@nantiangong/contracts'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DeityPayload, HomePayload } from '../../../components/admin/content/model/payloads'
import { contentKeys } from './keys'
import { initialPayload } from './api'
import { useContentEntryApi } from './useContent'

/*
 * 編輯頁的內容操作（ContentEditor 使用）：
 * - 成功後以伺服器回應更新這一筆的快取，列表、待審與引用選單標記為過期；
 * - 發布改變了公開內容，所有內容快取（含引用選單）都要更新；
 * - 網址代稱只在「可修改」且不是單筆內容時送出；
 * - 發布前檢查的問題清單帶上欄位名稱。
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

function detail(patch: Partial<Schemas['ContentEntryDetailDto']>): Schemas['ContentEntryDetailDto'] {
  return {
    id: 'entry-1',
    kind: 'DEITY',
    key: null,
    slug: 'qingshui',
    slugEditable: true,
    singleton: false,
    title: '清水祖師',
    draftVersion: 6,
    draft: { kind: 'DEITY', name: '清水祖師', category: 'MAIN', description: null, image: null, statueCount: 1, ancestralTemple: '', sortOrder: 1 },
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

function setup<K extends 'DEITY' | 'HOME'>(kind: K, queryId: string, entry: { id: string; slugEditable: boolean; singleton: boolean }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const keys = {
    detail: contentKeys.detail(kind, queryId),
    list: contentKeys.list(kind, { page: 1 }),
    review: contentKeys.review,
    options: contentKeys.options(kind, ''),
    otherKind: contentKeys.list('EVENT', {}),
  }
  for (const key of Object.values(keys)) queryClient.setQueryData(key, { cached: true })
  const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children)
  const hook = renderHook(() => useContentEntryApi(kind, queryId, entry, { name: '神明名稱' }), { wrapper })
  const invalidated = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated
  return { hook, queryClient, keys, invalidated }
}

describe('useContentEntryApi', () => {
  it('送審成功：更新這一筆的快取，同種類的列表、待審與引用選單標記為過期，其他種類不動', async () => {
    fetchMock.mockResolvedValue(json(200, { data: detail({ draftVersion: 7, review: { requestedVersion: 7, requestedBy: null, requestedAt: '2026-12-12T00:00:00.000Z' } }) }))
    const { hook, queryClient, keys, invalidated } = setup('DEITY', 'entry-1', { id: 'entry-1', slugEditable: true, singleton: false })

    await act(async () => {
      await hook.result.current.submit(6)
    })

    expect(queryClient.getQueryData(keys.detail)).toMatchObject({ draftVersion: 7, status: { review: 'pending' } })
    expect(invalidated(keys.list)).toBe(true)
    expect(invalidated(keys.review)).toBe(true)
    expect(invalidated(keys.options)).toBe(true)
    expect(invalidated(keys.otherKind)).toBe(false)
  })

  it('發布成功：所有內容快取都更新（公開內容改變會影響其他頁的引用選單）', async () => {
    fetchMock.mockResolvedValue(json(200, { data: { status: 'PUBLISHED', message: '已發布', revisionNo: 1, entry: detail({ hasUnpublishedChanges: false }) } }))
    const { hook, keys, invalidated } = setup('DEITY', 'entry-1', { id: 'entry-1', slugEditable: true, singleton: false })

    let unchanged: boolean | undefined
    await act(async () => {
      unchanged = (await hook.result.current.publish(6)).unchanged
    })

    expect(unchanged).toBe(false)
    expect(invalidated(keys.otherKind)).toBe(true)
  })

  it('單筆內容以 singleton 載入：同時存到 singleton 與實際 id 的快取，且儲存時不送網址代稱', async () => {
    const home = detail({ id: 'home-uuid', kind: 'HOME', slug: null, singleton: true, slugEditable: true, title: '首頁', draft: initialPayload('HOME', {}) })
    fetchMock.mockResolvedValue(json(200, { data: home }))
    const { hook, queryClient } = setup('HOME', 'singleton', { id: 'home-uuid', slugEditable: true, singleton: true })

    const payload: HomePayload = initialPayload('HOME', {})
    await act(async () => {
      await hook.result.current.saveDraft({ payload: { slug: 'should-not-send', payload }, expectedVersion: 6, checkpoint: false })
    })

    const body = JSON.parse(await fetchMock.mock.calls[0][0].text()) as Record<string, unknown>
    expect(body).not.toHaveProperty('slug')
    expect(queryClient.getQueryData(contentKeys.detail('HOME', 'singleton'))).toMatchObject({ id: 'home-uuid' })
    expect(queryClient.getQueryData(contentKeys.detail('HOME', 'home-uuid'))).toMatchObject({ id: 'home-uuid' })
  })

  it('網址代稱已鎖定（發布過）時儲存不送代稱', async () => {
    fetchMock.mockResolvedValue(json(200, { data: detail({}) }))
    const { hook } = setup('DEITY', 'entry-1', { id: 'entry-1', slugEditable: false, singleton: false })
    const payload: DeityPayload = initialPayload('DEITY', { name: '清水祖師' })
    await act(async () => {
      await hook.result.current.saveDraft({ payload: { slug: 'new-slug', payload }, expectedVersion: 6, checkpoint: true })
    })
    const body = JSON.parse(await fetchMock.mock.calls[0][0].text()) as Record<string, unknown>
    expect(body).not.toHaveProperty('slug')
    expect(body).toMatchObject({ expectedVersion: 6, checkpoint: true })
  })

  it('發布前檢查：每次重新向伺服器確認，問題帶上欄位名稱', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(json(200, { data: { ok: false, unchanged: false, issues: [{ path: 'name', category: 'MISSING', message: '請填寫名稱' }] } })))
    const { hook } = setup('DEITY', 'entry-1', { id: 'entry-1', slugEditable: true, singleton: false })

    let check: Awaited<ReturnType<typeof hook.result.current.publishCheck>> | undefined
    await act(async () => {
      check = await hook.result.current.publishCheck()
      await hook.result.current.publishCheck()
    })

    expect(check).toEqual({ ok: false, unchanged: false, issues: [{ path: 'name', label: '神明名稱', message: '請填寫名稱' }] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(new URL(fetchMock.mock.calls[0][0].url).pathname).toBe('/api/v1/admin/content/DEITY/entry-1/publish-check')
  })
})
