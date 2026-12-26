import type { components } from '@nantiangong/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, InvalidResponseError } from '../api/errors'
import { fetchDeities, fetchPreview, fetchPrivacyNotice, fetchServicesPageData } from './api.server'

/*
 * 官網 SSR 讀取公開 API：
 * - 公開頁不帶使用者 Cookie；
 * - 網站尚未初始化（站台資料 404）對訪客是「暫時無法提供」（503），不是「找不到頁面」；
 * - 草稿預覽需要登入：只在預覽時轉送本次請求的 Cookie，指定版本時帶 revisionId；
 *   預覽回應缺少該項目時視為契約錯誤。
 */

const fetchMock = vi.fn<(request: Request) => Promise<Response>>()

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_ORIGIN', 'http://api.internal:3000')
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function requests(): Request[] {
  return fetchMock.mock.calls.map(([request]) => request)
}

function deity(id: string, category: components['schemas']['DeityCategory']): components['schemas']['PublicDeityDto'] {
  return { id, slug: id, name: id, category, description: null, image: null, statueCount: null, ancestralTemple: '', sortOrder: 0 }
}

describe('公開資料', () => {
  it('神明依主祀、陪祀、護法的順序串接；公開請求不帶 Cookie', async () => {
    fetchMock.mockResolvedValue(
      json(200, {
        data: { main: [deity('main-1', 'MAIN')], companions: [deity('c-1', 'COMPANION'), deity('c-2', 'COMPANION')], guardians: [deity('g-1', 'GUARDIAN')] },
      }),
    )
    const deities = await fetchDeities()
    expect(deities.map((d) => d.slug)).toEqual(['main-1', 'c-1', 'c-2', 'g-1'])
    // 空字串的祖廟轉成 null，畫面顯示洽詢提示
    expect(deities[0].ancestralTemple).toBeNull()
    expect(requests()[0].url).toBe('http://api.internal:3000/api/v1/public/deities')
    expect(requests()[0].headers.get('cookie')).toBeNull()
  })

  it('網站資料 404（尚未初始化或未發布）轉成 503 SITE_NOT_READY，保留 requestId', async () => {
    fetchMock.mockResolvedValue(json(404, { error: { code: 'NOT_FOUND', message: '尚未發布', requestId: 'req-404' } }))
    const error: unknown = await fetchPrivacyNotice().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 503, code: 'SITE_NOT_READY', requestId: 'req-404' })
  })

  it('網站資料的其他錯誤原樣丟出', async () => {
    fetchMock.mockResolvedValue(json(500, { error: { code: 'INTERNAL_ERROR', message: '錯誤' } }))
    await expect(fetchPrivacyNotice()).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR' })
  })

  it('服務項目頁：橫幅取自網站資料；網站資料讀不到時仍列出服務，服務讀不到才算失敗', async () => {
    const service = { id: 's1', slug: 'mingpan', name: '命盤論事', mark: '命', tagline: '', image: null, sortOrder: 0, booking: { serviceId: 'b1', enabled: true, specialDateOnly: false, allowMultiSlot: false } }
    const failed = () => json(500, { error: { code: 'INTERNAL_ERROR', message: '錯誤' } })
    let site = () => json(200, { data: { servicesBanner: { image: null, text: '每月都有科儀' } } })
    let services = () => json(200, { data: [service] })
    fetchMock.mockImplementation((request) => Promise.resolve(new URL(request.url).pathname.endsWith('/site') ? site() : services()))
    expect(await fetchServicesPageData()).toMatchObject({ services: [{ slug: 'mingpan' }], banner: { image: null, text: '每月都有科儀' } })
    site = failed
    expect(await fetchServicesPageData()).toMatchObject({ services: [{ slug: 'mingpan' }], banner: { image: null, text: null } })
    services = failed
    await expect(fetchServicesPageData()).rejects.toMatchObject({ status: 500 })
  })
})

describe('fetchPreview（後台草稿預覽）', () => {
  it('轉送本次請求的 Cookie，指定版本時帶 revisionId', async () => {
    fetchMock.mockResolvedValue(json(401, { error: { code: 'UNAUTHENTICATED', message: '請先登入' } }))
    await expect(fetchPreview('EVENT', 'e-1', 'rev-2', { cookie: 'nt_session=abc' })).rejects.toMatchObject({ status: 401 })

    const request = requests()[0]
    const url = new URL(request.url)
    expect(url.pathname).toBe('/api/v1/admin/content/EVENT/e-1/preview')
    expect(url.searchParams.get('revisionId')).toBe('rev-2')
    expect(request.headers.get('cookie')).toBe('nt_session=abc')
  })

  it('沒有指定版本時不帶 revisionId', async () => {
    fetchMock.mockResolvedValue(json(403, { error: { code: 'FORBIDDEN', message: '沒有權限' } }))
    await expect(fetchPreview('DEITY', 'd-1', null, { cookie: 'nt_session=abc' })).rejects.toMatchObject({ status: 403 })
    expect(new URL(requests()[0].url).searchParams.has('revisionId')).toBe(false)
  })

  it('預覽回應缺少該項目時視為契約錯誤，不再讀取其他資料', async () => {
    fetchMock.mockResolvedValue(
      json(200, { data: { kind: 'EVENT', revisionId: null, site: null, service: null, event: null, deity: null, priest: null } }),
    )
    const error: unknown = await fetchPreview('EVENT', 'e-1', null, { cookie: 'nt_session=abc' }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(InvalidResponseError)
    expect(error).toMatchObject({ message: expect.stringContaining('法會活動') })
    expect(requests()).toHaveLength(1)
  })
})
