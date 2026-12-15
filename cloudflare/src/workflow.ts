import type { D1Database } from '@cloudflare/workers-types'
import { z } from 'zod'
import { requiredFieldIssues } from '../../apps/api/src/modules/content/content-publish-check'
import { collectEntryRefs } from '../../apps/api/src/modules/content/content-refs'
import {
  type Actor,
  audit,
  changeNumber,
  conflict,
  credit,
  forbidden,
  generation,
  invalid,
  notFound,
  ok,
  problem,
  supervisor,
} from './common'
import { type Row, detail, listItem, select, singleton, title, validRefs } from './entries'
import { payloadSchema, versionSchema } from './validation'
import { futureActiveSql } from './booking'

// 服務尚未結束的有效預約數；不是服務時回 null
async function futureActive(db: D1Database, row: Row) {
  if (row.kind !== 'SERVICE' || !row.booking) return null
  const serviceId = JSON.parse(row.booking).serviceId
  return Number(await db.prepare(futureActiveSql).bind(serviceId, new Date().toISOString()).first('n'))
}

async function check(db: D1Database, row: Row) {
  const payload = detail(row).draft
  const issues = requiredFieldIssues(payload, row.slug, !singleton(row.kind))
  if (!payloadSchema.safeParse(payload).success) issues.push({ path: '', category: 'INVALID', message: '請確認欄位格式與連結' })
  if (!(await validRefs(db, payload, true)))
    issues.push({ path: '', category: 'REFERENCE', message: '請確認引用的圖片仍可使用，且相關內容都已發布' })
  return { ok: !issues.length, issues, unchanged: !detail(row).hasUnpublishedChanges }
}

async function references(db: D1Database, id: string, all = false) {
  const sql = all
    ? 'SELECT id,draft AS payload FROM entries UNION ALL SELECT entry_id AS id,payload FROM revisions'
    : 'SELECT e.id,r.payload FROM entries e JOIN revisions r ON e.published_id=r.id'
  const rows = await db.prepare(sql).all<{ id: string; payload: string }>()
  return rows.results.flatMap((r) => {
    const p = JSON.parse(r.payload)
    return collectEntryRefs(p)
      .filter((ref) => ref.targetEntryId === id)
      .map((ref) => ({
        entryId: r.id,
        kind: p.kind,
        title: title(p),
        fieldPath: ref.fieldPath,
        label: p.kind === 'TEMPLE' ? '宮廟介紹的主神' : ref.targetKind === 'SERVICE' ? '首頁的精選服務' : '首頁的精選道長',
      }))
  })
}

const withdraw = versionSchema.extend({
  reason: z.string().trim().max(500).optional(),
  confirmedActiveAppointments: z.int().nonnegative().optional(),
})
const restore = versionSchema.extend({ revisionId: z.uuid() })
const transition = () => problem(409, 'INVALID_TRANSITION', '目前的內容狀態不允許這項操作')
const inUse = () => problem(409, 'CONTENT_IN_USE', '其他內容仍引用這筆資料，請先移除引用')
const guard = `id=? AND version=? AND ${changeNumber}=? AND ${supervisor}`

async function remove(db: D1Database, actor: Actor, row: Row, q: URLSearchParams, marker: number) {
  if (singleton(row.kind) || row.first_published || row.published_id) return transition()
  if (Number(q.get('expectedVersion')) !== row.version) return conflict()
  if ((await references(db, row.id, true)).length) return inUse()
  const args = [row.id, row.version, marker, actor.id]
  const [, removed] = await db.batch([
    db.prepare(`DELETE FROM revisions WHERE entry_id IN (SELECT id FROM entries WHERE ${guard})`).bind(...args),
    db.prepare(`DELETE FROM entries WHERE ${guard}`).bind(...args),
    audit(db, actor, 'content.deleted', row.id),
  ])
  return removed.meta.changes ? new Response(null, { status: 204 }) : conflict()
}

export async function workflow(
  request: Request,
  db: D1Database,
  actor: Actor,
  row: Row,
  action: string | undefined,
  q: URLSearchParams,
) {
  if (actor.role !== 'SUPERVISOR') return forbidden()
  if (request.method === 'GET') {
    if (action === 'publish-check') return ok(await check(db, row))
    if (action === 'impact')
      return ok({ publicReferences: await references(db, row.id), futureActiveAppointments: await futureActive(db, row) })
    return notFound()
  }
  const marker = await generation(db)
  if (request.method === 'DELETE' && !action) return remove(db, actor, row, q, marker)
  if (request.method !== 'POST' || !action) return notFound()
  if (!['publish', 'unpublish', 'archive', 'unarchive', 'restore'].includes(action)) return notFound()
  if (!!row.archived !== (action === 'unarchive')) return transition()
  const now = new Date().toISOString()
  const user = JSON.stringify(credit(actor))
  const data = await request.json()
  if (data?.expectedVersion !== row.version) return conflict()
  let draft = row.draft,
    published = row.published_id,
    archived = row.archived
  let revision: string | null = null
  let code: string
  const changes: Record<string, unknown> = { draftVersion: { from: row.version, to: row.version + 1 } }
  if (action === 'publish') {
    if (!versionSchema.safeParse(data).success) return invalid()
    const result = await check(db, row)
    if (!result.ok)
      return Response.json(
        { error: { code: 'PUBLISH_BLOCKED', message: '發布前檢查未通過', details: { issues: result.issues } } },
        { status: 409 },
      )
    if (result.unchanged) return ok({ status: 'UNCHANGED', entry: detail(row), revisionNo: row.num, message: '已是目前版本' })
    code = 'published'
    revision = crypto.randomUUID()
  } else if (action === 'restore') {
    const input = restore.safeParse(data)
    if (!input.success) return invalid()
    const prior = await db
      .prepare('SELECT payload,num FROM revisions WHERE entry_id=? AND id=?')
      .bind(row.id, input.data.revisionId)
      .first<{ payload: string; num: number }>()
    if (!prior) return notFound()
    if (!(await validRefs(db, JSON.parse(prior.payload)))) return invalid('舊版本引用的內容已無法使用')
    draft = prior.payload
    changes.revisionNo = prior.num
    code = 'revision_restored'
  } else {
    if (singleton(row.kind)) return transition()
    if (action === 'unarchive') {
      if (!versionSchema.safeParse(data).success) return invalid()
      archived = null
      code = 'unarchived'
    } else {
      const input = withdraw.safeParse(data)
      if (!input.success) return invalid()
      if (action === 'unpublish' && !published) return transition()
      if (action === 'unpublish' && !input.data.reason) return invalid('請提供下架原因')
      if ((await references(db, row.id)).length) return inUse()
      // 下架或封存後停止接受新申請，既有預約保留；有未來的有效預約時須先確認筆數
      const appointments = await futureActive(db, row)
      if (appointments !== null && appointments > (input.data.confirmedActiveAppointments ?? 0)) {
        const message = `此服務有 ${appointments} 筆未來的有效預約。操作後停止接受新申請，既有預約會保留供宮方處理；請確認後再執行`
        return Response.json(
          {
            error: {
              code: 'CONFLICT',
              message,
              fieldErrors: { confirmedActiveAppointments: [`請確認 ${appointments} 筆未來的有效預約`] },
              details: { futureActiveAppointments: appointments },
            },
          },
          { status: 409 },
        )
      }
      if (appointments !== null) changes.futureActiveAppointments = appointments
      if (input.data.reason) changes.reason = input.data.reason
      published = null
      if (action === 'archive') archived = now
      code = action === 'archive' ? 'archived' : 'unpublished'
    }
  }
  const batch = [
    db
      .prepare(
        `UPDATE entries SET draft=?,published_id=?,archived=?,updated=?,author=?,review=NULL,version=version+1 WHERE ${guard}`,
      )
      .bind(draft, published, archived, now, user, row.id, row.version, marker, actor.id),
    audit(db, actor, 'content.' + code, row.id, changes),
  ]
  // 新版本與發布指標同一筆交易，版本衝突時兩者都不寫入。
  if (revision)
    batch.push(
      db
        .prepare(
          `INSERT INTO revisions(id,entry_id,num,source,payload,created,author)
        SELECT ?,?,(SELECT COALESCE(MAX(num),0)+1 FROM revisions WHERE entry_id=?),'PUBLISH',?,?,? WHERE changes()=1`,
        )
        .bind(revision, row.id, row.id, draft, now, user),
      db
        .prepare('UPDATE entries SET published_id=?,first_published=coalesce(first_published,?) WHERE id=? AND changes()=1')
        .bind(revision, now, row.id),
    )
  batch.push(db.prepare(select + ' AND e.id=?').bind(row.kind, row.id))
  const results = await db.batch<Row>(batch)
  if (!results[0].meta.changes) return conflict()
  const entry = detail(results.at(-1)!.results[0])
  return revision
    ? ok({ status: 'PUBLISHED', revisionNo: entry.published?.revisionNo, entry, message: '已發布至私人預覽站' })
    : ok(entry)
}

const orderSchema = z.strictObject({
  items: z
    .array(versionSchema.extend({ id: z.uuid() }))
    .min(1)
    .max(100),
})
export async function publishOrder(request: Request, db: D1Database, actor: Actor, kind: string) {
  if (actor.role !== 'SUPERVISOR') return forbidden()
  const input = orderSchema.safeParse(await request.json())
  if (!input.success) return invalid()
  const items = input.data.items
  if (new Set(items.map((i) => i.id)).size !== items.length) return invalid()
  const marker = await generation(db)
  const rows = await db
    .prepare(select + ' AND e.archived IS NULL')
    .bind(kind)
    .all<Row>()
  const byId = new Map(rows.results.map((r) => [r.id, r]))
  if (items.some((i) => byId.get(i.id)?.version !== i.expectedVersion)) return conflict()
  const order = items.map(({ id }, i) => {
    const row = byId.get(id)!
    const sortOrder = (i + 1) * 10
    const revision = row.published && JSON.parse(row.published).sortOrder !== sortOrder ? crypto.randomUUID() : null
    return { id, sortOrder, revision }
  })
  const now = new Date().toISOString(),
    user = JSON.stringify(credit(actor))
  // 只替換已發布版本的排序欄位，其他尚未發布的編輯留在草稿中。
  const json = JSON.stringify(order)
  const cte = `WITH positions AS (SELECT json_extract(value,'$.id') AS entryId,json_extract(value,'$.sortOrder') AS position,
      json_extract(value,'$.revision') AS revision FROM json_each(?))`
  const [published, updated, , current] = await db.batch<Row>([
    db
      .prepare(
        `${cte} INSERT INTO revisions(id,entry_id,num,source,payload,created,author)
      SELECT p.revision,e.id,(SELECT MAX(num)+1 FROM revisions WHERE entry_id=e.id),'ORDER',
      json_set(r.payload,'$.sortOrder',p.position),?,? FROM positions p JOIN entries e ON e.id=p.entryId JOIN revisions r ON r.id=e.published_id
      WHERE p.revision IS NOT NULL AND ${changeNumber}=? AND ${supervisor}`,
      )
      .bind(json, now, user, marker, actor.id),
    db
      .prepare(
        `${cte} UPDATE entries SET version=version+1,updated=?,author=?,draft=json_set(draft,'$.sortOrder',p.position),
      published_id=coalesce(p.revision,published_id),review=json_set(review,'$.requestedVersion',version+1)
      FROM positions p WHERE entries.id=p.entryId AND ${changeNumber}=? AND ${supervisor}`,
      )
      .bind(json, now, user, marker, actor.id),
    db
      .prepare(
        `${cte} INSERT INTO changes(actor,action,target,created,details)
      SELECT ?,'content.reordered',entryId,?,json_object('sortOrder',position) FROM positions WHERE changes()>0`,
      )
      .bind(json, actor.id, now),
    db
      .prepare(
        select +
          " AND e.id IN (SELECT json_extract(value,'$.id') FROM json_each(?)) ORDER BY json_extract(e.draft,'$.sortOrder')",
      )
      .bind(kind, json),
  ])
  if (!updated.meta.changes) return conflict()
  return ok({
    publishedCount: published.meta.changes,
    draftOnlyCount: current.results.filter((r) => !r.published_id).length,
    items: current.results.map(listItem),
  })
}
