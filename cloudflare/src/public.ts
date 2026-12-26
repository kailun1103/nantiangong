import type { D1Database } from '@cloudflare/workers-types'
import type { ContentPayload, ContentPayloadByKind } from '../../apps/api/src/modules/content/dto/payloads.dto'
import { PublicMapper, bySortOrder } from '../../apps/api/src/modules/content/content-public.mapper'
import { type PublicMediaInfo, parseHeroVariant } from '../../apps/api/src/modules/content/public-image'
import { taipeiToday } from '../../apps/api/src/common/time/taipei-time'
import { notFound, ok } from './common'
import heroStatic from '../hero-static/manifest.json'

type PublicRow = { id: string; slug: string; payload: string; booking: string | null }
type Item = Omit<PublicRow, 'payload'> & { payload: ContentPayload }
type Kind = keyof ContentPayloadByKind
export type Snapshot = Awaited<ReturnType<typeof publicData>>

// 官網只從已發布版本組成。草稿預覽只替換指定的一項，其他資料沿用同一次請求的快照。
export async function publicData(db: D1Database) {
  const [rows, media, hero] = await db.batch([
    db.prepare(`SELECT e.id,COALESCE(e.slug,'') AS slug,r.payload,e.booking FROM entries e
      JOIN revisions r ON r.id=e.published_id WHERE e.archived IS NULL`),
    db.prepare(
      "SELECT id,json_extract(detail,'$.width') width,json_extract(detail,'$.height') height,json_extract(detail,'$.variants') variants FROM media WHERE json_extract(detail,'$.status')='READY' AND json_extract(detail,'$.trashedAt') IS NULL",
    ),
    db.prepare("SELECT media_id,variant FROM files WHERE variant GLOB 'hero-*'"),
  ])
  const images = new Map<string, PublicMediaInfo>()
  for (const row of media.results as Record<string, unknown>[]) {
    const id = String(row.id)
    images.set(id, {
      id,
      ready: true,
      width: Number(row.width),
      height: Number(row.height),
      variants: JSON.parse(String(row.variants)),
    })
  }
  // 首頁主視覺高解析版（由 cloudflare/hero-images.mjs 上傳）。files 沒有寬高欄位：寬度取自名稱，
  // 4:3 橫幅的高為寬 × 3/4，整張圖依照片資訊的長寬比換算（公開資料只用到寬度）
  for (const row of hero.results as { media_id: string; variant: string }[]) {
    const info = images.get(row.media_id)
    const parsed = parseHeroVariant(row.variant)
    if (!info || !parsed) continue
    const { width } = parsed
    const [h, w] = parsed.focalKey === 'full' && info.width && info.height ? [info.height, info.width] : [3, 4]
    const height = Math.round((width * h) / w)
    info.heroVariants = [...(info.heroVariants ?? []), { variant: row.variant, width, height }]
  }
  // 首頁主視覺的 AVIF 與模糊預覽隨網站部署；換了照片時對不上 mediaId，自動改用上面的 hero-*
  const heroInfo = images.get(heroStatic.mediaId)
  if (heroInfo) {
    const { focalKey, placeholder, files } = heroStatic
    heroInfo.heroStatic = { focalKey, placeholder, avif: files.map(({ name, width }) => ({ url: '/assets/' + name, width })) }
  }
  const now = new Date()
  const mapper = new PublicMapper(images, now)
  const items: Item[] = (rows.results as PublicRow[]).map((r) => ({ ...r, payload: JSON.parse(r.payload) }))
  const of = <K extends Kind>(kind: K) =>
    items.filter((i) => i.payload.kind === kind) as Array<Omit<Item, 'payload'> & { payload: ContentPayloadByKind[K] }>
  function booking(item: Item) {
    const b = item.booking ? JSON.parse(item.booking) : {}
    return {
      serviceId: b.serviceId ?? item.id,
      enabled: !!b.bookingEnabled,
      specialDateOnly: !!b.specialDateOnly,
      allowMultiSlot: !!b.allowMultiSlot,
    }
  }
  const services = () =>
    of('SERVICE')
      .map((e) => mapper.serviceSummary(e, booking(e)))
      .sort(bySortOrder)
  const priests = () =>
    of('PRIEST')
      .map((e) => mapper.priest(e))
      .sort(bySortOrder)
  function featured<T extends { id: string }>(list: T[], ids: string[]) {
    return ids.flatMap((id) => list.filter((i) => i.id === id))
  }
  function site(replace?: ContentPayload) {
    const home = replace?.kind === 'HOME' ? replace : of('HOME')[0]?.payload
    const temple = replace?.kind === 'TEMPLE' ? replace : of('TEMPLE')[0]?.payload
    const settings = replace?.kind === 'SITE_SETTINGS' ? replace : of('SITE_SETTINGS')[0]?.payload
    if (!home || !temple || !settings) return null
    const main = of('DEITY').find((e) => e.id === temple.mainDeityId)
    return mapper.site({
      home,
      temple,
      settings,
      mainDeity: main ? mapper.deity(main) : null,
      featuredServices: home.featuredServiceIds.length ? featured(services(), home.featuredServiceIds) : services(),
      featuredPriests: featured(priests(), home.featuredPriestIds),
    })
  }
  async function preview(kind: string, id: string, revision: string | null) {
    const row = await db
      .prepare(
        `SELECT e.id,COALESCE(e.slug,'') slug,e.booking,
      CASE WHEN ? IS NULL THEN e.draft ELSE r.payload END payload FROM entries e
      LEFT JOIN revisions r ON r.entry_id=e.id AND r.id=?
      WHERE e.kind=? AND (e.id=? OR (?='singleton' AND e.kind IN ('HOME','TEMPLE','SITE_SETTINGS')))`,
      )
      .bind(revision, revision, kind, id, id)
      .first<PublicRow>()
    if (!row?.payload) return notFound()
    const payload: ContentPayload = JSON.parse(row.payload)
    const base = { kind, revisionId: revision, site: null, service: null, event: null, deity: null, priest: null }
    switch (payload.kind) {
      case 'SERVICE':
        return ok({ ...base, service: mapper.serviceDetail({ ...row, payload }, booking({ ...row, payload })) })
      case 'EVENT':
        return ok({ ...base, event: mapper.eventDetail({ ...row, payload }, taipeiToday(now)) })
      case 'DEITY':
        return ok({ ...base, deity: mapper.deity({ ...row, payload }) })
      case 'PRIEST':
        return ok({ ...base, priest: mapper.priest({ ...row, payload }) })
      default:
        return ok({ ...base, site: site(payload) })
    }
  }
  return async (path: string, match: RegExpExecArray | null, revision: string | null) => {
    if (match) return preview(match[1], match[2], revision)
    if (path === 'public/site') {
      const data = site()
      return data ? ok(data) : notFound()
    }
    if (path === 'public/priests') return ok(priests())
    if (path === 'public/services') return ok(services())
    if (path === 'public/deities') {
      const all = of('DEITY')
        .map((e) => mapper.deity(e))
        .sort(bySortOrder)
      return ok({
        main: all.filter((d) => d.category === 'MAIN'),
        companions: all.filter((d) => d.category === 'COMPANION'),
        guardians: all.filter((d) => d.category === 'GUARDIAN'),
      })
    }
    if (path === 'public/events') {
      const all = of('EVENT')
        .map((e) => mapper.eventSummary(e, taipeiToday(now)))
        .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
      return ok({ upcoming: all.filter((e) => e.upcoming), past: all.filter((e) => !e.upcoming).reverse() })
    }
    const event = of('EVENT').find((e) => path === 'public/events/' + e.slug)
    if (event) return ok(mapper.eventDetail(event, taipeiToday(now)))
    const service = of('SERVICE').find((e) => path === 'public/services/' + e.slug)
    if (service) return ok(mapper.serviceDetail(service, booking(service)))
    return notFound()
  }
}
