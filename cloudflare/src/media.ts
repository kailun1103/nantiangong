import { Buffer } from 'node:buffer'
import type { ApiSchemas } from '@nantiangong/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import { DEFAULT_MEDIA_CATEGORIES } from '../../apps/api/src/modules/media/media.constants'
import { collectMediaRefs } from '../../apps/api/src/modules/content/content-refs'
import { parseHeroVariant } from '../../apps/api/src/modules/content/public-image'
import {
  type Actor,
  type Env,
  audit,
  conflict,
  credit,
  digest,
  invalid,
  notFound,
  ok,
  pageOf,
  problem,
  changeNumber,
  generation,
  supervisor,
  forbidden,
} from './common'
import { title } from './entries'
import { editMedia } from './validation'

type Detail = ApiSchemas['MediaDetailDto']
type Stored = { id: string; detail: string; version: number }
type Part = { variant: string; key: string; mime: string; bytes: number; hash: string; buffer: ArrayBuffer }

// 瀏覽器上傳的四種寬度（長邊像素）與單檔上限。400／960 供後台縮圖與預覽，1600／2400 供寬螢幕的滿版照片
const SIZES = [
  ['w400', 250000],
  ['w960', 900000],
  ['w1600', 2000000],
  ['w2400', 4000000],
] as const
const PART = 45000

// D1 回傳 BLOB 時會轉成數字陣列，大圖解析耗時接近免費版每次請求 10 ms 的 CPU 上限。
// 讀寫一律改用十六進位字串（hex／unhex），由 Buffer 原生轉換，耗時約為十分之一。
async function read(env: Env, id: string, variant: string, request: Request) {
  // 尚未補上大圖的舊照片，改送 960 的版本；首頁主視覺高解析版（hero-*）沒有替代，缺少時 404
  const fallback = variant === 'w1600' || variant === 'w2400' ? 'w960' : variant
  const item = await env.DB.prepare(
    'SELECT variant,mime,bytes,sha256 FROM files WHERE media_id=? AND variant IN (?,?) ORDER BY variant=? DESC LIMIT 1',
  )
    .bind(id, variant, fallback, variant)
    .first<{ variant: string; mime: string; bytes: number; sha256: string }>()
  if (!item) return notFound()
  const etag = '"' + item.sha256 + '"'
  // 瀏覽器已有同一份檔案：不必再從 D1 組出整張圖
  const known = (request.headers.get('If-None-Match') ?? '').split(',').map((tag) => tag.trim().replace(/^W\//, ''))
  if (known.includes(etag)) return new Response(null, { status: 304, headers: { ETag: etag } })
  const headers = new Headers({ 'Content-Type': item.mime, 'Content-Length': String(item.bytes), ETag: etag })
  if (request.method === 'HEAD') return new Response(null, { headers })
  const { results } = await env.DB.prepare('SELECT hex(data) AS data FROM thumbnails WHERE media_id=? AND variant=? ORDER BY part')
    .bind(id, item.variant)
    .all<{ data: string }>()
  const bytes = new Uint8Array(item.bytes)
  let offset = 0
  for (const row of results) {
    const chunk = Buffer.from(row.data, 'hex')
    if (offset + chunk.length > bytes.length) return notFound()
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return offset === item.bytes ? new Response(bytes, { headers }) : notFound()
}

export function serveImage(request: Request, env: Env) {
  const match = /^\/media\/([a-f0-9-]+)\/(w400|w960|w1600|w2400|hero-[a-z0-9-]+)$/.exec(new URL(request.url).pathname)
  if (!match || (match[2].startsWith('hero-') && !parseHeroVariant(match[2]))) return notFound()
  return read(env, match[1], match[2], request)
}
function identify(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  if (buffer.byteLength < 16) return null
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) return 'image/png'
  if (view.getUint16(0) === 0xffd8 && view.getUint8(2) === 0xff) return 'image/jpeg'
  if (view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) return 'image/webp'
  return null
}
async function upload(request: Request, env: Env, actor: Actor) {
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) return invalid()
  const form = await request.formData()
  const width = Number(form.get('width')),
    height = Number(form.get('height'))
  // width／height 是最大一張（w2400）的實際尺寸
  if (![width, height].every((n) => Number.isSafeInteger(n) && n > 0) || Math.max(width, height) > 2400)
    return invalid('圖片尺寸不正確')
  const id = crypto.randomUUID()
  const parts: Part[] = []
  const variants: Detail['variants'] = []
  const filename = String(form.get('filename') || '照片').slice(0, 255)
  for (const [variant, limit] of SIZES) {
    const file = form.get(variant)
    if (!(file instanceof File) || file.size > limit) return invalid('圖片或縮圖缺失或過大')
    const buffer = await file.arrayBuffer()
    const mime = identify(buffer)
    if (!mime || mime !== file.type) return problem(415, 'INVALID_MEDIA_TYPE', '圖片格式錯誤')
    parts.push({ variant, key: 'uploads/' + id + '/' + variant, mime, bytes: file.size, hash: await digest(buffer), buffer })
    const ratio = Math.min(1, Number(variant.slice(1)) / Math.max(width, height))
    variants.push({
      variant,
      width: Math.max(1, Math.round(width * ratio)),
      height: Math.max(1, Math.round(height * ratio)),
      bytes: file.size,
      url: '/media/' + id + '/' + variant,
    })
  }
  const source = parts[1]
  const existing = await env.DB.prepare('SELECT detail FROM media WHERE sha256=?').bind(source.hash).first<Stored>()
  if (existing) return ok({ media: JSON.parse(existing.detail), duplicate: true, message: '這張圖片已在媒體庫中' })
  const now = new Date().toISOString()
  const detail: Detail = {
    id,
    width,
    height,
    originalFilename: filename.slice(0, 255),
    title: filename.replace(/\.[^.]+$/, '').slice(0, 100),
    mime: source.mime,
    bytes: source.bytes,
    sha256: source.hash,
    tags: [],
    category: '未分類',
    defaultAlt: '',
    focalX: 0.5,
    focalY: 0.5,
    source: 'UPLOAD',
    createdBy: credit(actor),
    updatedBy: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
    trashedAt: null,
    usageCount: 0,
    status: 'READY',
    canRetry: false,
    processingError: null,
    variants,
    thumbnailUrl: variants[0].url,
    previewUrl: variants[1].url,
  }
  const { DB } = env
  const batch = [
    DB.prepare('INSERT INTO media(id,sha256,detail,version,created) VALUES(?,?,?,1,?)').bind(
      id,
      source.hash,
      JSON.stringify(detail),
      now,
    ),
    audit(DB, actor, 'upload', id),
  ]
  for (const part of parts) {
    batch.push(
      DB.prepare('INSERT INTO files(media_id,variant,object_key,mime,bytes,sha256) VALUES(?,?,?,?,?,?)').bind(
        id,
        part.variant,
        part.key,
        part.mime,
        part.bytes,
        part.hash,
      ),
    )
    for (let offset = 0; offset < part.bytes; offset += PART) {
      const chunk = Buffer.from(part.buffer, offset, Math.min(PART, part.bytes - offset))
      batch.push(
        DB.prepare('INSERT INTO thumbnails(media_id,variant,part,data) VALUES(?,?,?,unhex(?))').bind(
          id,
          part.variant,
          offset / PART,
          chunk.toString('hex'),
        ),
      )
    }
  }
  try {
    await DB.batch(batch)
  } catch (error) {
    const winner = await DB.prepare('SELECT detail FROM media WHERE sha256=?').bind(source.hash).first<Stored>()
    if (winner) return ok({ media: JSON.parse(winner.detail), duplicate: true, message: '這張圖片已在媒體庫中' })
    throw error
  }
  return ok({ media: detail, duplicate: false, message: '上傳成功' })
}

const locations = {
  HOME: ['首頁', 'home'],
  TEMPLE: ['宮廟', 'temple'],
  SITE_SETTINGS: ['網站資訊', 'site-settings'],
  EVENT: ['活動', 'events'],
  SERVICE: ['服務', 'services'],
  PRIEST: ['道長', 'priests'],
  DEITY: ['神明', 'deities'],
}
async function usages(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT id,kind,draft AS payload,NULL AS rev,NULL AS num,published_id FROM entries
    UNION ALL SELECT e.id,e.kind,r.payload,r.id,r.num,e.published_id FROM entries e JOIN revisions r ON r.entry_id=e.id`,
    )
    .all<{
      id: string
      kind: keyof typeof locations
      payload: string
      rev: string | null
      num: number | null
      published_id: string | null
    }>()
  const map = new Map<string, ApiSchemas['MediaUsageDto'][]>()
  for (const row of rows.results) {
    const p = JSON.parse(row.payload)
    const [kindLabel, route] = locations[row.kind]
    const editPath = '/admin/content/' + route + (['home', 'temple', 'site-settings'].includes(route) ? '' : '/' + row.id)
    for (const ref of collectMediaRefs(p)) {
      const list = map.get(ref.mediaId) ?? []
      list.push({
        id: (row.rev ?? row.id) + ':' + ref.fieldPath,
        entryId: row.id,
        kind: row.kind,
        kindLabel,
        entryTitle: title(p),
        fieldPath: ref.fieldPath,
        scope: row.rev ? 'REVISION' : 'DRAFT',
        revisionId: row.rev,
        revisionNo: row.num,
        isPublished: !!row.rev && row.rev === row.published_id,
        editPath,
      })
      map.set(ref.mediaId, list)
    }
  }
  return map
}

async function lifecycle(db: D1Database, actor: Actor, id: string, action: 'trash' | 'restore' | 'purge') {
  if (actor.role !== 'SUPERVISOR') return forbidden()
  const marker = await generation(db)
  const row = await db.prepare('SELECT * FROM media WHERE id=?').bind(id).first<Stored>()
  if (!row) return notFound()
  const detail: Detail = JSON.parse(row.detail)
  if (!!detail.trashedAt !== (action !== 'trash')) return problem(409, 'INVALID_TRANSITION', '請重新整理確認回收桶狀態')
  if (action !== 'restore' && (await usages(db)).has(id)) return problem(409, 'MEDIA_IN_USE', '圖片仍在使用中')
  const guard = `id=? AND version=? AND ${changeNumber}=? AND ${supervisor}`
  const params = [id, row.version, marker, actor.id]
  // 永久刪除依 media_id 清掉所有檔案（含首頁主視覺高解析版 hero-*）；移到回收桶則全部保留，還原後不必重新產生
  if (action === 'purge') {
    const [, , result] = await db.batch([
      db.prepare(`DELETE FROM thumbnails WHERE media_id IN (SELECT id FROM media WHERE ${guard})`).bind(...params),
      db.prepare(`DELETE FROM files WHERE media_id IN (SELECT id FROM media WHERE ${guard})`).bind(...params),
      db.prepare(`DELETE FROM media WHERE ${guard}`).bind(...params),
      audit(db, actor, 'media.purged', id),
    ])
    return result.meta.changes ? new Response(null, { status: 204 }) : conflict()
  }
  const now = new Date().toISOString()
  const next = {
    ...detail,
    updatedAt: now,
    updatedBy: credit(actor),
    version: row.version + 1,
    trashedAt: action === 'trash' ? now : null,
  }
  const [result] = await db.batch([
    db.prepare(`UPDATE media SET detail=?,version=version+1 WHERE ${guard}`).bind(JSON.stringify(next), ...params),
    audit(db, actor, action === 'trash' ? 'media.trashed' : 'media.restored', id),
  ])
  return result.meta.changes ? ok(next) : conflict()
}

export async function media(request: Request, env: Env, actor: Actor, parts: string[], q: URLSearchParams) {
  const [id, action] = parts
  const db = env.DB
  if (request.method === 'POST' && !id) return upload(request, env, actor)
  if (id && request.method === 'POST' && parts.length === 2 && (action === 'trash' || action === 'restore'))
    return lifecycle(db, actor, id, action)
  if (id && request.method === 'DELETE' && parts.length === 1) return lifecycle(db, actor, id, 'purge')
  if (request.method === 'GET' && parts.length <= 2) {
    const usage = await usages(db)
    if (action === 'usages') return ok(usage.get(id) ?? [])
    if (action) return notFound()
    const all = !id || id === 'facets'
    const rows = await db
      .prepare('SELECT id,detail FROM media WHERE ? OR id=? ORDER BY created DESC')
      .bind(all ? 1 : 0, id ?? '')
      .all<Stored>()
    const items = rows.results.map((row): Detail => ({ ...JSON.parse(row.detail), usageCount: usage.get(row.id)?.length ?? 0 }))
    if (id === 'facets')
      return ok({
        categories: [...new Set([...DEFAULT_MEDIA_CATEGORIES, ...items.flatMap((i) => (i.category ? [i.category] : []))])],
        tags: [...new Set(items.flatMap((i) => i.tags))],
      })
    if (id) return items[0] ? ok(items[0]) : notFound()
    const term = (q.get('q') ?? '').toLowerCase()
    const filtered = items.filter(
      (i) =>
        !!i.trashedAt === (q.get('trashed') === 'true') &&
        (!term || [i.title, i.originalFilename, i.defaultAlt, ...i.tags].join(' ').toLowerCase().includes(term)) &&
        (!q.get('status') || q.get('status') === i.status) &&
        (!q.get('category') || q.get('category') === (i.category || '未分類')) &&
        (!q.get('tag') || i.tags.includes(q.get('tag')!)) &&
        (!q.get('usage') || i.usageCount > 0 === (q.get('usage') === 'IN_USE')),
    )
    const sort = q.get('sort')
    filtered.sort(
      (a, b) =>
        (q.get('order') === 'asc' ? 1 : -1) *
        (sort === 'bytes'
          ? a.bytes - b.bytes
          : sort === 'title'
            ? a.title.localeCompare(b.title, 'zh-TW')
            : a.createdAt.localeCompare(b.createdAt)),
    )
    return pageOf(filtered, q)
  }
  if (request.method !== 'PATCH' || !id || action) return problem(403, 'FORBIDDEN')
  const input = editMedia.safeParse(await request.json())
  if (!input.success) return invalid()
  const row = await db.prepare('SELECT * FROM media WHERE id=?').bind(id).first<Stored>()
  if (!row) return notFound()
  const { expectedVersion, ...patch } = input.data
  const detail = {
    ...JSON.parse(row.detail),
    ...patch,
    updatedBy: credit(actor),
    updatedAt: new Date().toISOString(),
    version: row.version + 1,
  }
  const [result] = await db.batch([
    db
      .prepare('UPDATE media SET detail=?,version=version+1 WHERE id=? AND version=?')
      .bind(JSON.stringify(detail), id, expectedVersion),
    audit(db, actor, 'media', id),
  ])
  return result.meta.changes ? ok(detail) : conflict()
}
