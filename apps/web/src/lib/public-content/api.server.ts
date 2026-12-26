import { createServerApiClient, type ServerApiOptions } from '../api/client.server'
import { ApiError, InvalidResponseError } from '../api/errors'
import { unwrap } from '../api/result'
import { describeTemple } from './format'
import { PREVIEW_KIND_LABELS, type PreviewData, type PreviewKind } from './preview'
import {
  toDeity,
  toEventDetail,
  toEventSummary,
  toHome,
  toPriest,
  toPublicSite,
  toServiceDetail,
  toServicesBanner,
  toServiceSummary,
  toTempleDetail,
} from './mappers'
import type { ApiSchemas } from '@nantiangong/contracts'
import type {
  AboutPageData,
  DeityView,
  EventDetail,
  EventSummary,
  HomePageData,
  PriestView,
  PublicSite,
  RichTextDoc,
  ServiceDetail,
  ServicesBanner,
  ServiceSummary,
} from './types'

/*
 * 官網 SSR 讀取公開 API（GET /api/v1/public/*）。只讀已發布版本；未發布、下架或不存在回 404。
 * 公開頁不帶使用者 Cookie（每次建立新的 server client，不在伺服器保存使用者狀態）。
 * 錯誤以 ApiError／NetworkError 丟出，由 loader 的 loadOrThrow 轉成 404 或 503。
 */

/** 首頁近期法會最多顯示幾場 */
const HOME_UPCOMING_LIMIT = 3

function client(options?: ServerApiOptions) {
  return createServerApiClient(options)
}

/**
 * 全站共用資料。API 回 404 表示網站尚未初始化或尚未發布，對訪客而言是暫時無法提供（503），
 * 不是網址錯誤；轉成 503 後，各頁與預覽都顯示暫時失敗畫面，而不是「找不到頁面」。
 */
async function getSiteDto() {
  try {
    const body = await unwrap(client().GET('/api/v1/public/site'))
    return body.data
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      throw new ApiError({ status: 503, code: 'SITE_NOT_READY', message: error.message, requestId: error.requestId })
    }
    throw error
  }
}

/** root loader：全站共用的宮名、聯絡資訊與預設 SEO */
export async function fetchPublicSite(): Promise<PublicSite> {
  return toPublicSite(await getSiteDto())
}

export async function fetchServices(): Promise<ServiceSummary[]> {
  const body = await unwrap(client().GET('/api/v1/public/services'))
  return body.data.map(toServiceSummary)
}

export async function fetchService(slug: string): Promise<ServiceDetail> {
  const body = await unwrap(client().GET('/api/v1/public/services/{slug}', { params: { path: { slug } } }))
  return toServiceDetail(body.data)
}

export async function fetchEvents(): Promise<{ upcoming: EventSummary[]; past: EventSummary[] }> {
  const events = await getEventListDto()
  return { upcoming: events.upcoming.map(toEventSummary), past: events.past.map(toEventSummary) }
}

export async function fetchEvent(slug: string): Promise<EventDetail> {
  const body = await unwrap(client().GET('/api/v1/public/events/{slug}', { params: { path: { slug } } }))
  return toEventDetail(body.data)
}

type DeityDto = ApiSchemas['PublicDeityDto']
type PriestDto = ApiSchemas['PublicPriestDto']

/** 已發布神明：主祀、陪祀、護法依序串接（各分類內保持後台設定的順序） */
async function getDeityDtos(): Promise<DeityDto[]> {
  const body = await unwrap(client().GET('/api/v1/public/deities'))
  const { main, companions, guardians } = body.data
  return [...main, ...companions, ...guardians]
}

async function getPriestDtos(): Promise<PriestDto[]> {
  const body = await unwrap(client().GET('/api/v1/public/priests'))
  return body.data
}

export async function fetchDeities(): Promise<DeityView[]> {
  return (await getDeityDtos()).map(toDeity)
}

export async function fetchPriests(): Promise<PriestView[]> {
  return (await getPriestDtos()).map(toPriest)
}

type SiteDto = ApiSchemas['PublicSiteDto']
type EventListDto = ApiSchemas['PublicEventListDto']

function buildHomePageData(site: SiteDto, events: EventListDto, priests: PriestDto[]): HomePageData {
  const home = toHome(site.home)
  return {
    home,
    // API 在未設定精選時已回全部已發布服務
    services: home.featuredServices,
    upcomingEvents: events.upcoming.slice(0, HOME_UPCOMING_LIMIT).map(toEventSummary),
    // 未設定精選道長時，介紹第一位已發布的道長
    priest: home.featuredPriests[0] ?? (priests[0] ? toPriest(priests[0]) : null),
  }
}

async function getEventListDto(): Promise<EventListDto> {
  return (await unwrap(client().GET('/api/v1/public/events'))).data
}

/** 首頁：首頁設定、精選服務／道長與近期法會 */
export async function fetchHomePageData(): Promise<HomePageData> {
  const [site, events, priests] = await Promise.all([getSiteDto(), getEventListDto(), getPriestDtos()])
  return buildHomePageData(site, events, priests)
}

/**
 * 宮廟資料指定的主祀：清單裡有同一位時用清單裡的那一筆。
 * 預覽主祀神明的草稿時，清單裡的是草稿（replaceById 已換上），宮廟資料附帶的仍是已發布版本，不能拿來蓋掉草稿。
 * 官網的清單與宮廟資料都只有已發布版本，結果不變。
 */
function resolveMainDeity(site: SiteDto, deities: DeityDto[]): DeityDto | null {
  const main = site.temple.mainDeity
  if (!main) return null
  return deities.find((d) => d.id === main.id) ?? main
}

/** 宮廟資料指定的主祀排在神明清單最前面（預覽宮廟草稿改了主祀時也正確） */
function withMainDeityFirst(main: DeityDto | null, deities: DeityDto[]): DeityDto[] {
  if (!main) return deities
  return [main, ...deities.filter((d) => d.id !== main.id)]
}

function buildAboutPageData(site: SiteDto, deityDtos: DeityDto[], priestDtos: PriestDto[]): AboutPageData {
  const mainDeity = resolveMainDeity(site, deityDtos)
  const deities = withMainDeityFirst(mainDeity, deityDtos).map(toDeity)
  const priests = priestDtos.map(toPriest)
  const temple = toTempleDetail({ ...site.temple, mainDeity })
  const main = deities.find((d) => d.category === 'MAIN')
  return {
    temple,
    deities,
    priests,
    description: describeTemple({
      templeName: site.info.templeName,
      mainDeityName: main?.name ?? temple.mainDeity?.name ?? null,
      statueCount: main?.statueCount ?? temple.mainDeity?.statueCount ?? null,
      ancestralTemple: main?.ancestralTemple ?? temple.mainDeity?.ancestralTemple ?? null,
      lineage: temple.lineage,
    }),
  }
}

/** 關於頁：宮廟沿革、神明與道長 */
export async function fetchAboutPageData(): Promise<AboutPageData> {
  const [site, deities, priests] = await Promise.all([getSiteDto(), getDeityDtos(), getPriestDtos()])
  return buildAboutPageData(site, deities, priests)
}

/** 服務項目頁：已發布的服務（依後台順序）與最上方的橫幅；網站資料暫時讀不到時仍列出服務，改用一般標題 */
export async function fetchServicesPageData(): Promise<{ services: ServiceSummary[]; banner: ServicesBanner }> {
  const [services, banner] = await Promise.all([
    fetchServices(),
    getSiteDto().then(toServicesBanner, (): ServicesBanner => ({ image: null, text: null })),
  ])
  return { services, banner }
}

/** 隱私權告知文字（網站設定）；未設定時為 null */
export async function fetchPrivacyNotice(): Promise<RichTextDoc | null> {
  return (await getSiteDto()).privacyNotice
}

/** 以預覽的項目取代清單中同一筆（依 id）；從未發布的新項目加在最後 */
function replaceById<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((existing) => existing.id === item.id) ? items.map((existing) => (existing.id === item.id ? item : existing)) : [...items, item]
}

function missing(kind: PreviewKind): never {
  throw new InvalidResponseError(`預覽回應缺少${PREVIEW_KIND_LABELS[kind]}資料`)
}

/**
 * 草稿預覽：GET /api/v1/admin/content/:kind/:id/preview（需登入，轉送本次請求的 Cookie）。
 * 預覽的項目以草稿或指定版本組成；畫面其餘部分（頁首頁尾、其他清單）使用已發布資料。
 */
export async function fetchPreview(
  kind: PreviewKind,
  id: string,
  revisionId: string | null,
  options: Pick<ServerApiOptions, 'cookie'>,
): Promise<PreviewData> {
  const previewBody = await unwrap(
    client({ cookie: options.cookie }).GET('/api/v1/admin/content/{kind}/{id}/preview', {
      // API 的 kind 參數為大寫種類（網址上的小寫寫法已在路由轉換）
      params: { path: { kind, id }, query: revisionId ? { revisionId } : {} },
    }),
  )
  const preview = previewBody.data

  switch (kind) {
    case 'SERVICE': {
      const service = preview.service ?? missing(kind)
      const [site, services] = await Promise.all([getSiteDto(), fetchServices()])
      return {
        kind,
        title: service.name,
        site: toPublicSite(site),
        service: toServiceDetail(service),
        others: services.filter((s) => s.slug !== service.slug),
      }
    }
    case 'EVENT': {
      const event = preview.event ?? missing(kind)
      const site = await getSiteDto()
      return { kind, title: event.title, site: toPublicSite(site), event: toEventDetail(event) }
    }
    case 'HOME': {
      const site = preview.site ?? missing(kind)
      const [events, priests] = await Promise.all([getEventListDto(), getPriestDtos()])
      return { kind, title: '首頁', site: toPublicSite(site), home: buildHomePageData(site, events, priests) }
    }
    case 'TEMPLE': {
      const site = preview.site ?? missing(kind)
      const [deities, priests] = await Promise.all([getDeityDtos(), getPriestDtos()])
      return { kind, title: site.temple.name, site: toPublicSite(site), about: buildAboutPageData(site, deities, priests) }
    }
    case 'DEITY': {
      const deity = preview.deity ?? missing(kind)
      const [site, deities, priests] = await Promise.all([getSiteDto(), getDeityDtos(), getPriestDtos()])
      return { kind, title: deity.name, site: toPublicSite(site), about: buildAboutPageData(site, replaceById(deities, deity), priests) }
    }
    case 'PRIEST': {
      const priest = preview.priest ?? missing(kind)
      const [site, deities, priests] = await Promise.all([getSiteDto(), getDeityDtos(), getPriestDtos()])
      return { kind, title: priest.name, site: toPublicSite(site), about: buildAboutPageData(site, deities, replaceById(priests, priest)) }
    }
    case 'SITE_SETTINGS': {
      const site = preview.site ?? missing(kind)
      return { kind, title: '網站資訊', site: toPublicSite(site), privacy: site.privacyNotice, servicesBanner: toServicesBanner(site) }
    }
  }
}
