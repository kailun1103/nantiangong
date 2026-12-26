import type { components } from '@nantiangong/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/errors'
import { fetchAboutPageData, fetchHomePageData, fetchPreview } from './api.server'

/*
 * 官網首頁與「關於本宮」的資料組裝（api.server.ts 的 buildHomePageData／buildAboutPageData 與草稿預覽）：
 * - 只讀公開 API（/api/v1/public/*），不帶使用者 Cookie：未發布的草稿不會出現在官網；
 * - 首頁：近期法會最多 3 場、精選服務、精選道長（沒設定時用第一位已發布的道長，都沒有時為 null）；
 * - 關於頁：宮廟指定的主祀排第一（不重複），其餘維持主祀、陪祀、護法的順序；一句話介紹只用已發布的事實；
 * - 資料缺漏：空字串轉成 null、空白宗旨略過、沒有圖片為 null（畫面顯示洽詢提示或佔位圖）；
 * - 草稿預覽：只有被預覽的那一筆換成草稿，其他部分仍用已發布資料。
 */

type Schemas = components['schemas']
type SiteDto = Schemas['PublicSiteDto']
type DeityDto = Schemas['PublicDeityDto']
type PriestDto = Schemas['PublicPriestDto']
type EventDto = Schemas['PublicEventSummaryDto']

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

function paths(): string[] {
  return requests().map((request) => new URL(request.url).pathname)
}

/** 依網址回應；沒有設定的網址回 500，測試會直接失敗 */
function routes(table: Record<string, () => Response>) {
  fetchMock.mockImplementation((request) => {
    const handler = table[new URL(request.url).pathname]
    return Promise.resolve(handler ? handler() : json(500, { error: { code: 'UNEXPECTED', message: request.url } }))
  })
}

const ok = (data: unknown) => () => json(200, { data })

function image(mediaId: string, alt = `${mediaId} 照片`): Schemas['PublicImageDto'] {
  return {
    mediaId,
    alt,
    focalX: 0.4,
    focalY: 0.6,
    zoom: 1.2,
    width: 1600,
    height: 1200,
    src: `/media/${mediaId}/w960`,
    srcSet: [
      { url: `/media/${mediaId}/w400`, width: 400 },
      { url: `/media/${mediaId}/w960`, width: 960 },
    ],
  }
}

const doc = (text: string): Schemas['RichTextDocDto'] => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

function deity(id: string, category: Schemas['DeityCategory'], patch: Partial<DeityDto> = {}): DeityDto {
  return { id, slug: id, name: id, category, description: null, image: null, statueCount: null, ancestralTemple: '', sortOrder: 0, ...patch }
}

function priest(id: string, patch: Partial<PriestDto> = {}): PriestDto {
  return { id, slug: id, name: id, daoName: null, lineage: null, bio: null, image: null, sortOrder: 0, ...patch }
}

function event(slug: string, patch: Partial<EventDto> = {}): EventDto {
  return {
    id: `id-${slug}`,
    slug,
    title: slug,
    date: '2026-12-20',
    startTime: null,
    endTime: null,
    location: '本宮',
    summary: '摘要',
    cover: null,
    upcoming: true,
    isDemo: false,
    ...patch,
  }
}

function service(slug: string, patch: Partial<Schemas['PublicServiceSummaryDto']> = {}): Schemas['PublicServiceSummaryDto'] {
  return {
    id: `id-${slug}`,
    slug,
    name: slug,
    mark: '',
    tagline: `${slug} 說明`,
    image: null,
    sortOrder: 0,
    booking: { serviceId: `svc-${slug}`, enabled: true, specialDateOnly: false, allowMultiSlot: false },
    ...patch,
  }
}

const emptySeo: Schemas['PublicSeoDto'] = { title: null, description: null, ogImage: null }

function site(patch: { home?: Partial<SiteDto['home']>; temple?: Partial<SiteDto['temple']>; templeName?: string } = {}): SiteDto {
  const templeName = patch.templeName ?? '南天宮'
  return {
    info: {
      templeName,
      shortName: templeName,
      subName: '',
      phoneDisplay: '02-1234-5678',
      phoneHref: 'tel:+886212345678',
      lineUrl: 'https://lin.ee/test',
      instagramAccounts: [],
      facebookAccounts: [],
      address: '台北市測試街1號',
      addressLine1: '台北市',
      addressLine2: '測試街1號',
      floor: null,
      mapQuery: '台北市測試街1號',
      mapsEmbedUrl: 'https://www.google.com/maps?q=x&output=embed',
      mapsDirectionsUrl: 'https://www.google.com/maps/dir/?api=1&destination=x',
      mrt: null,
      parking: null,
      openingHours: null,
    },
    temple: {
      name: templeName,
      shortName: templeName,
      subName: '',
      lineage: null,
      principles: [],
      history: null,
      image: null,
      mainDeity: null,
      seo: emptySeo,
      ...patch.temple,
    },
    home: {
      heroImage: null,
      tagline: null,
      lead: null,
      intro: null,
      primaryCta: null,
      interiorImage: null,
      sections: ['hero', 'intro', 'services', 'events', 'priest', 'contact'],
      featuredServices: [],
      featuredPriests: [],
      seo: emptySeo,
      ...patch.home,
    },
    seo: { siteTitle: `${templeName}官網`, description: '說明', ogImage: null },
    privacyNotice: null,
    bookingNotice: null,
    bookingWindow: { startOffsetDays: 1, days: 30 },
    headerTheme: { preset: 'PAPER', customColor: null },
    servicesBanner: { image: null, text: null },
  }
}

function deityList(main: DeityDto[], companions: DeityDto[] = [], guardians: DeityDto[] = []) {
  return { main, companions, guardians }
}

describe('fetchHomePageData（首頁）', () => {
  it('只讀公開 API 的網站、法會與道長資料，不帶 Cookie（草稿不會出現在官網）', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/events': ok({ upcoming: [], past: [] }),
      '/api/v1/public/priests': ok([]),
    })
    await fetchHomePageData()

    expect(paths().sort()).toEqual(['/api/v1/public/events', '/api/v1/public/priests', '/api/v1/public/site'])
    for (const request of requests()) {
      expect(request.method).toBe('GET')
      expect(request.headers.get('cookie')).toBeNull()
    }
  })

  it('近期法會最多 3 場，維持 API 的順序（由近到遠），已結束的不列入', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/events': ok({
        upcoming: [event('e1'), event('e2'), event('e3'), event('e4')],
        past: [event('old', { upcoming: false })],
      }),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchHomePageData()
    expect(data.upcomingEvents.map((e) => e.slug)).toEqual(['e1', 'e2', 'e3'])
  })

  it('沒有近期法會時為空清單（畫面顯示「目前沒有」提示，不報錯）', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/events': ok({ upcoming: [], past: [event('old', { upcoming: false })] }),
      '/api/v1/public/priests': ok([]),
    })
    expect((await fetchHomePageData()).upcomingEvents).toEqual([])
  })

  it('服務：列出首頁設定的精選服務（依設定順序），代表字未填時用名稱第一個字', async () => {
    routes({
      '/api/v1/public/site': ok(site({ home: { featuredServices: [service('補運', { mark: '  ' }), service('命盤', { mark: '命' })] } })),
      '/api/v1/public/events': ok({ upcoming: [], past: [] }),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchHomePageData()
    expect(data.services.map((s) => [s.slug, s.mark])).toEqual([
      ['補運', '補'],
      ['命盤', '命'],
    ])
    // 官網資料不帶預約用的內部 id
    expect(data.services[0]).not.toHaveProperty('booking')
    expect(data.services[0]).not.toHaveProperty('id')
  })

  it('道長：有精選道長時用第一位精選，不用已發布清單的第一位', async () => {
    routes({
      '/api/v1/public/site': ok(site({ home: { featuredPriests: [priest('featured', { daoName: '玄真' }), priest('second')] } })),
      '/api/v1/public/events': ok({ upcoming: [], past: [] }),
      '/api/v1/public/priests': ok([priest('first-published'), priest('featured')]),
    })
    const data = await fetchHomePageData()
    expect(data.priest).toMatchObject({ slug: 'featured', daoName: '玄真' })
  })

  it('道長：沒設定精選時介紹第一位已發布的道長；完全沒有已發布道長時為 null（不顯示該區塊）', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/events': ok({ upcoming: [], past: [] }),
      '/api/v1/public/priests': ok([priest('first', { daoName: '', lineage: '  ' }), priest('second')]),
    })
    const withPriests = await fetchHomePageData()
    // 法號、宗派空白時轉成 null，畫面不顯示該列
    expect(withPriests.priest).toEqual({ slug: 'first', name: 'first', daoName: null, lineage: null, bio: null, image: null })

    fetchMock.mockReset()
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/events': ok({ upcoming: [], past: [] }),
      '/api/v1/public/priests': ok([]),
    })
    expect((await fetchHomePageData()).priest).toBeNull()
  })

  it('首頁欄位缺漏：空白的標語、說明、SEO 轉成 null；按鈕缺文字或網址視為沒有；沒有圖片為 null', async () => {
    routes({
      '/api/v1/public/site': ok(
        site({
          home: {
            tagline: '   ',
            lead: '',
            primaryCta: { label: '預約', href: '  ' },
            heroImage: null,
            interiorImage: null,
            seo: { title: '', description: '  ', ogImage: null },
          },
        }),
      ),
      '/api/v1/public/events': ok({ upcoming: [], past: [] }),
      '/api/v1/public/priests': ok([]),
    })
    const { home } = await fetchHomePageData()
    expect(home).toMatchObject({ tagline: null, lead: null, primaryCta: null, heroImage: null, interiorImage: null, intro: null })
    expect(home.seo).toEqual({ title: null, description: null, ogImage: null })
  })

  it('首頁欄位齊全：文字去掉前後空白，圖片保留焦點、放大與各尺寸，區塊依設定的順序（隱藏的區塊不出現）', async () => {
    routes({
      '/api/v1/public/site': ok(
        site({
          home: {
            tagline: ' 誠心祈福 ',
            lead: '台北正一道壇',
            primaryCta: { label: ' 線上預約 ', href: ' /appointment ' },
            heroImage: image('hero'),
            intro: doc('本宮簡介'),
            sections: ['hero', 'events', 'intro'],
          },
        }),
      ),
      '/api/v1/public/events': ok({ upcoming: [event('e1', { cover: image('cover'), startTime: '', endTime: '10:00' })], past: [] }),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchHomePageData()
    expect(data.home).toMatchObject({ tagline: '誠心祈福', lead: '台北正一道壇', primaryCta: { label: '線上預約', href: '/appointment' } })
    expect(data.home.sections).toEqual(['hero', 'events', 'intro'])
    expect(data.home.heroImage).toEqual({
      mediaId: 'hero',
      alt: 'hero 照片',
      focalX: 0.4,
      focalY: 0.6,
      zoom: 1.2,
      width: 1600,
      height: 1200,
      src: '/media/hero/w960',
      srcSet: [
        { url: '/media/hero/w400', width: 400 },
        { url: '/media/hero/w960', width: 960 },
      ],
    })
    // 法會時間未填（空字串）視為整日
    expect(data.upcomingEvents[0]).toMatchObject({ cover: { mediaId: 'cover' }, startTime: null, endTime: '10:00' })
  })

  it('任一份公開資料讀取失敗時整頁失敗（由 loader 轉成暫時無法提供），不組出缺一塊的首頁', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/events': () => json(503, { error: { code: 'API_UNAVAILABLE', message: '暫時無法提供' } }),
      '/api/v1/public/priests': ok([]),
    })
    const error: unknown = await fetchHomePageData().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 503 })
  })

  it('網站尚未發布（站台資料 404）時轉成 503，不顯示「找不到頁面」', async () => {
    routes({
      '/api/v1/public/site': () => json(404, { error: { code: 'NOT_FOUND', message: '尚未發布' } }),
      '/api/v1/public/events': ok({ upcoming: [], past: [] }),
      '/api/v1/public/priests': ok([]),
    })
    await expect(fetchHomePageData()).rejects.toMatchObject({ status: 503, code: 'SITE_NOT_READY' })
  })
})

describe('fetchAboutPageData（關於本宮）', () => {
  it('只讀公開 API（網站、神明、道長），不帶 Cookie', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([])),
      '/api/v1/public/priests': ok([]),
    })
    await fetchAboutPageData()
    expect(paths().sort()).toEqual(['/api/v1/public/deities', '/api/v1/public/priests', '/api/v1/public/site'])
    for (const request of requests()) expect(request.headers.get('cookie')).toBeNull()
  })

  it('神明依主祀、陪祀、護法排列，各分類內維持後台設定的順序', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([deity('main', 'MAIN')], [deity('c2', 'COMPANION'), deity('c1', 'COMPANION')], [deity('g1', 'GUARDIAN')])),
      '/api/v1/public/priests': ok([priest('p2'), priest('p1')]),
    })
    const data = await fetchAboutPageData()
    expect(data.deities.map((d) => d.slug)).toEqual(['main', 'c2', 'c1', 'g1'])
    expect(data.priests.map((p) => p.slug)).toEqual(['p2', 'p1'])
  })

  it('宮廟資料指定的主祀排第一，且不重複出現', async () => {
    const main = deity('qingshui', 'MAIN', { name: '清水祖師' })
    routes({
      '/api/v1/public/site': ok(site({ temple: { mainDeity: main } })),
      '/api/v1/public/deities': ok(deityList([deity('other-main', 'MAIN'), main], [deity('c1', 'COMPANION')])),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchAboutPageData()
    expect(data.deities.map((d) => d.slug)).toEqual(['qingshui', 'other-main', 'c1'])
  })

  it('一句話介紹：有主祀、尊數、祖廟、宗派時全部列出', async () => {
    const main = deity('qingshui', 'MAIN', { name: '清水祖師', statueCount: 5, ancestralTemple: ' 安溪清水巖 ' })
    routes({
      '/api/v1/public/site': ok(site({ temple: { mainDeity: main, lineage: '台北正一道派' } })),
      '/api/v1/public/deities': ok(deityList([main])),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchAboutPageData()
    expect(data.description).toBe('南天宮主祀清水祖師，奉祀五尊，祖廟為安溪清水巖，屬台北正一道派。')
  })

  it('一句話介紹：尚未確認的事實（尊數、祖廟、宗派）略過，不寫出空白或 0', async () => {
    const main = deity('qingshui', 'MAIN', { name: '清水祖師', statueCount: 0, ancestralTemple: '' })
    routes({
      '/api/v1/public/site': ok(site({ temple: { mainDeity: main, lineage: '  ' } })),
      '/api/v1/public/deities': ok(deityList([main])),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchAboutPageData()
    expect(data.description).toBe('南天宮主祀清水祖師。')
    expect(data.temple.lineage).toBeNull()
  })

  it('沒有任何已發布神明、宮廟也沒指定主祀時，介紹只寫宮名', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([], [deity('c1', 'COMPANION')])),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchAboutPageData()
    expect(data.description).toBe('南天宮。')
    expect(data.deities.map((d) => d.category)).toEqual(['COMPANION'])
  })

  it('宮廟沒有指定主祀時，以已發布神明中的主祀寫介紹', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([deity('mazu', 'MAIN', { name: '天上聖母', statueCount: 3 })])),
      '/api/v1/public/priests': ok([]),
    })
    expect((await fetchAboutPageData()).description).toBe('南天宮主祀天上聖母，奉祀三尊。')
  })

  it('宮廟欄位缺漏：宗旨去掉空白項目，沿革、照片、SEO 缺少時為 null', async () => {
    routes({
      '/api/v1/public/site': ok(site({ temple: { principles: [' 仁 ', '', '  ', '義'], history: null, image: null, seo: { title: '', description: null, ogImage: null } } })),
      '/api/v1/public/deities': ok(deityList([])),
      '/api/v1/public/priests': ok([]),
    })
    const { temple } = await fetchAboutPageData()
    expect(temple).toEqual({
      principles: ['仁', '義'],
      lineage: null,
      mainDeity: null,
      history: null,
      image: null,
      seo: { title: null, description: null, ogImage: null },
    })
  })

  it('神明與道長缺少照片時為 null；有照片時保留替代文字與各尺寸', async () => {
    routes({
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([deity('main', 'MAIN', { image: image('main-photo', '主祀神像') })], [deity('c1', 'COMPANION')])),
      '/api/v1/public/priests': ok([priest('p1', { image: null, bio: doc('經歷') })]),
    })
    const data = await fetchAboutPageData()
    expect(data.deities[0].image).toMatchObject({ mediaId: 'main-photo', alt: '主祀神像', srcSet: [{ width: 400 }, { width: 960 }] })
    expect(data.deities[1].image).toBeNull()
    expect(data.priests[0]).toMatchObject({ image: null, bio: doc('經歷') })
  })
})

describe('fetchPreview（首頁與關於頁的草稿預覽）', () => {
  const previewPath = (kind: string, id: string) => `/api/v1/admin/content/${kind}/${id}/preview`

  function preview(kind: Schemas['ContentKind'], patch: Partial<Schemas['ContentPreviewDto']>): Schemas['ContentPreviewDto'] {
    return { kind, revisionId: null, site: null, service: null, event: null, deity: null, priest: null, ...patch }
  }

  it('首頁草稿：首頁設定用草稿，法會與道長仍用已發布資料；不再讀取已發布的網站資料', async () => {
    routes({
      [previewPath('HOME', 'home-1')]: ok(preview('HOME', { site: site({ home: { tagline: '草稿標語', featuredPriests: [] } }) })),
      '/api/v1/public/events': ok({ upcoming: [event('e1'), event('e2'), event('e3'), event('e4')], past: [] }),
      '/api/v1/public/priests': ok([priest('published-priest')]),
    })
    const data = await fetchPreview('HOME', 'home-1', null, { cookie: 'nt_session=abc' })

    expect(data.kind).toBe('HOME')
    if (data.kind !== 'HOME') throw new Error('預期為首頁預覽')
    expect(data.home.home.tagline).toBe('草稿標語')
    expect(data.home.upcomingEvents).toHaveLength(3)
    expect(data.home.priest?.slug).toBe('published-priest')
    expect(paths()).not.toContain('/api/v1/public/site')
    // 只有預覽請求帶登入 Cookie，公開資料不帶
    for (const request of requests()) {
      const isPreview = new URL(request.url).pathname.endsWith('/preview')
      expect(request.headers.get('cookie')).toBe(isPreview ? 'nt_session=abc' : null)
    }
  })

  it('神明草稿：取代已發布清單中的同一筆（位置不變），其他神明維持已發布內容', async () => {
    const draft = deity('c1', 'COMPANION', { name: '陪祀（草稿名稱）' })
    routes({
      [previewPath('DEITY', 'c1')]: ok(preview('DEITY', { deity: draft })),
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([deity('main', 'MAIN')], [deity('c1', 'COMPANION', { name: '陪祀（已發布）' }), deity('c2', 'COMPANION')])),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchPreview('DEITY', 'c1', null, { cookie: 'nt_session=abc' })

    if (data.kind !== 'DEITY') throw new Error('預期為神明預覽')
    expect(data.title).toBe('陪祀（草稿名稱）')
    expect(data.about.deities.map((d) => [d.slug, d.name])).toEqual([
      ['main', 'main'],
      ['c1', '陪祀（草稿名稱）'],
      ['c2', 'c2'],
    ])
  })

  it('從未發布的新神明：預覽時加在清單最後，官網其他部分不受影響', async () => {
    routes({
      [previewPath('DEITY', 'new')]: ok(preview('DEITY', { deity: deity('new', 'GUARDIAN', { name: '新護法' }) })),
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([deity('main', 'MAIN')], [], [deity('g1', 'GUARDIAN')])),
      '/api/v1/public/priests': ok([priest('p1')]),
    })
    const data = await fetchPreview('DEITY', 'new', null, { cookie: 'nt_session=abc' })

    if (data.kind !== 'DEITY') throw new Error('預期為神明預覽')
    expect(data.about.deities.map((d) => d.slug)).toEqual(['main', 'g1', 'new'])
    expect(data.about.priests.map((p) => p.slug)).toEqual(['p1'])
  })

  it('道長草稿：取代同一位道長，未發布的新道長加在最後', async () => {
    routes({
      [previewPath('PRIEST', 'p1')]: ok(preview('PRIEST', { priest: priest('p1', { daoName: '草稿法號' }) })),
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([])),
      '/api/v1/public/priests': ok([priest('p1', { daoName: '已發布法號' }), priest('p2')]),
    })
    const replaced = await fetchPreview('PRIEST', 'p1', null, { cookie: 'nt_session=abc' })
    if (replaced.kind !== 'PRIEST') throw new Error('預期為道長預覽')
    expect(replaced.about.priests.map((p) => [p.slug, p.daoName])).toEqual([
      ['p1', '草稿法號'],
      ['p2', null],
    ])

    fetchMock.mockReset()
    routes({
      [previewPath('PRIEST', 'p9')]: ok(preview('PRIEST', { priest: priest('p9') })),
      '/api/v1/public/site': ok(site()),
      '/api/v1/public/deities': ok(deityList([])),
      '/api/v1/public/priests': ok([priest('p1')]),
    })
    const appended = await fetchPreview('PRIEST', 'p9', null, { cookie: 'nt_session=abc' })
    if (appended.kind !== 'PRIEST') throw new Error('預期為道長預覽')
    expect(appended.about.priests.map((p) => p.slug)).toEqual(['p1', 'p9'])
  })

  it('主祀神明的草稿：預覽顯示草稿內容（排第一、介紹與宮廟的主祀摘要都用草稿），不會被已發布版本蓋掉', async () => {
    const published = deity('qingshui', 'MAIN', { name: '清水祖師', statueCount: 5, ancestralTemple: '安溪清水巖', description: doc('已發布介紹') })
    const draft = deity('qingshui', 'MAIN', {
      name: '清水祖師',
      statueCount: 6,
      ancestralTemple: '安溪清水巖（草稿）',
      description: doc('草稿介紹'),
      image: image('draft-photo', '草稿神像'),
    })
    routes({
      [previewPath('DEITY', 'qingshui')]: ok(preview('DEITY', { deity: draft })),
      '/api/v1/public/site': ok(site({ temple: { mainDeity: published, lineage: '台北正一道派' } })),
      '/api/v1/public/deities': ok(deityList([published], [deity('c1', 'COMPANION')])),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchPreview('DEITY', 'qingshui', null, { cookie: 'nt_session=abc' })

    if (data.kind !== 'DEITY') throw new Error('預期為神明預覽')
    expect(data.about.deities.map((d) => d.slug)).toEqual(['qingshui', 'c1'])
    expect(data.about.deities[0]).toMatchObject({
      statueCount: 6,
      ancestralTemple: '安溪清水巖（草稿）',
      description: doc('草稿介紹'),
      image: { mediaId: 'draft-photo', alt: '草稿神像' },
    })
    expect(data.about.description).toBe('南天宮主祀清水祖師，奉祀六尊，祖廟為安溪清水巖（草稿），屬台北正一道派。')
    // 關於頁事實清單在找不到主祀分類時改用宮廟的主祀摘要，也要是草稿
    expect(data.about.temple.mainDeity).toEqual({ name: '清水祖師', statueCount: 6, ancestralTemple: '安溪清水巖（草稿）' })
    // 頁首頁尾仍是已發布的網站資料
    expect(data.site.temple.mainDeity).toEqual({ name: '清水祖師', statueCount: 5, ancestralTemple: '安溪清水巖' })
  })

  it('預覽過主祀神明的草稿後，官網的關於頁仍只顯示已發布內容（不帶 Cookie、不讀預覽）', async () => {
    const published = deity('qingshui', 'MAIN', { name: '清水祖師', statueCount: 5, ancestralTemple: '安溪清水巖', description: doc('已發布介紹') })
    const draft = deity('qingshui', 'MAIN', { name: '清水祖師', statueCount: 6, ancestralTemple: '安溪清水巖（草稿）', description: doc('草稿介紹') })
    routes({
      [previewPath('DEITY', 'qingshui')]: ok(preview('DEITY', { deity: draft })),
      '/api/v1/public/site': ok(site({ temple: { mainDeity: published } })),
      '/api/v1/public/deities': ok(deityList([published], [deity('c1', 'COMPANION')])),
      '/api/v1/public/priests': ok([]),
    })
    await fetchPreview('DEITY', 'qingshui', null, { cookie: 'nt_session=abc' })
    fetchMock.mockClear()

    const about = await fetchAboutPageData()
    expect(about.deities.map((d) => d.slug)).toEqual(['qingshui', 'c1'])
    expect(about.deities[0]).toMatchObject({ statueCount: 5, ancestralTemple: '安溪清水巖', description: doc('已發布介紹') })
    expect(about.description).toBe('南天宮主祀清水祖師，奉祀五尊，祖廟為安溪清水巖。')
    expect(about.temple.mainDeity).toEqual({ name: '清水祖師', statueCount: 5, ancestralTemple: '安溪清水巖' })
    expect(JSON.stringify(about)).not.toContain('草稿')
    expect(paths().sort()).toEqual(['/api/v1/public/deities', '/api/v1/public/priests', '/api/v1/public/site'])
    for (const request of requests()) expect(request.headers.get('cookie')).toBeNull()
  })

  it('宮廟草稿改了主祀：預覽時新的主祀排第一，介紹也用新的主祀', async () => {
    // 已發布的主祀有兩位，宮廟草稿把主祀從清水祖師改成天上聖母
    const newMain = deity('mazu', 'MAIN', { name: '天上聖母', statueCount: 2 })
    routes({
      [previewPath('TEMPLE', 'temple-1')]: ok(preview('TEMPLE', { site: site({ temple: { name: '南天宮', mainDeity: newMain } }) })),
      '/api/v1/public/deities': ok(deityList([deity('qingshui', 'MAIN', { name: '清水祖師', statueCount: 5 }), newMain], [deity('c1', 'COMPANION')])),
      '/api/v1/public/priests': ok([]),
    })
    const data = await fetchPreview('TEMPLE', 'temple-1', null, { cookie: 'nt_session=abc' })

    if (data.kind !== 'TEMPLE') throw new Error('預期為宮廟預覽')
    expect(data.about.deities.map((d) => d.slug)).toEqual(['mazu', 'qingshui', 'c1'])
    expect(data.about.description).toBe('南天宮主祀天上聖母，奉祀二尊。')
    expect(paths()).not.toContain('/api/v1/public/site')
  })
})
