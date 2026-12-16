import type { D1Database } from '@cloudflare/workers-types'
import { z } from 'zod'
import { type Actor, audit, conflict, forbidden, invalid, notFound, ok, pageOf, pagination, supervisor } from './common'

const users = `SELECT id,email,name AS displayName,role,CASE enabled WHEN 1 THEN 'ACTIVE' ELSE 'DISABLED' END AS status,
  created AS createdAt,updated AS updatedAt,NULL AS invitation FROM editors`
type User = Actor & { status: 'ACTIVE' | 'DISABLED'; updatedAt: string | null; createdAt: string | null }

const update = z.union([
  z.strictObject({ role: z.enum(['SUPERVISOR', 'ADMIN']) }),
  z.strictObject({ status: z.enum(['ACTIVE', 'DISABLED']) }),
  z.strictObject({
    displayName: z
      .string()
      .trim()
      .normalize()
      .min(1)
      .refine((s) => Array.from(s).length <= 50),
  }),
])
async function changeUser(request: Request, db: D1Database, actor: Actor, id: string) {
  const input = update.safeParse(await request.json())
  if (!input.success) return invalid()
  const data = input.data
  if (id === actor.id && !('displayName' in data)) return invalid('不能修改自己的角色或啟用狀態')
  const read = db.prepare(users + ' WHERE id=?').bind(id)
  const user = await read.first<User>()
  if (!user) return notFound()
  const field = 'role' in data ? 'role' : 'status' in data ? 'status' : 'displayName'
  const next = { ...user, ...data }
  if (next[field] === user[field]) return ok(user)
  const action =
    field === 'role'
      ? 'role_changed'
      : field === 'displayName'
        ? 'display_name_changed'
        : next.status === 'ACTIVE'
          ? 'enabled'
          : 'disabled'
  // 管理員不能對自己降權或停用。兩位管理員同時修改對方時，交易內再次確認發起人仍是啟用中的管理員（SUPERVISOR）。
  const [result, , current] = await db.batch<User>([
    db
      .prepare(`UPDATE editors SET name=?, role=?, enabled=?, updated=? WHERE id=? AND updated IS ? AND ${supervisor}`)
      .bind(
        next.displayName,
        next.role,
        next.status === 'ACTIVE' ? 1 : 0,
        new Date().toISOString(),
        id,
        user.updatedAt,
        actor.id,
      ),
    audit(db, actor, 'admin_user.' + action, id, { [field]: { from: user[field], to: next[field] } }),
    read,
  ])
  return result.meta.changes ? ok(current.results[0]) : conflict()
}

interface Log {
  id: number
  actor: string
  displayName: string | null
  action: string
  target: string
  created: string
  details: string | null
  category: string
  resourceType: string
}
const legacy: Record<string, string> = {
  create: 'content.created',
  draft: 'content.draft_saved',
  submit: 'content.submitted',
  media: 'media.updated',
  upload: 'media.uploaded',
}
async function logs(db: D1Database, q: URLSearchParams) {
  const { page, pageSize } = pagination(q)
  const source = `WITH history AS (SELECT c.*,e.name AS displayName,
    CASE WHEN c.action GLOB 'admin_user.*' THEN 'account'
    WHEN c.action IN ('media','upload') OR c.action GLOB 'media.*' THEN 'media'
    WHEN c.action GLOB 'appointment.*' THEN 'appointment' WHEN c.action GLOB 'slot.*' OR c.action GLOB 'internal_schedule.*' THEN 'slot'
    WHEN c.action GLOB 'booking_service.*' THEN 'booking_service' ELSE 'content' END AS category
    FROM changes c LEFT JOIN editors e ON c.actor=e.id),
    items AS (SELECT *,CASE WHEN action GLOB 'internal_schedule.*' THEN 'internal_schedule' ELSE CASE category WHEN 'account' THEN 'admin_user' WHEN 'media' THEN 'media_asset'
    WHEN 'appointment' THEN 'appointment' WHEN 'slot' THEN 'appointment_slot' WHEN 'booking_service' THEN 'booking_service'
    ELSE 'content_entry' END END AS resourceType FROM history)`
  const params: string[] = []
  const where: string[] = []
  for (const [name, test] of Object.entries({
    actorId: 'actor=?',
    category: 'category=?',
    resourceType: 'resourceType=?',
    resourceId: 'target=?',
    dateFrom: "date(created,'+8 hours')>=?",
    dateTo: "date(created,'+8 hours')<=?",
  })) {
    const value = q.get(name)
    if (value) {
      where.push(test)
      params.push(value)
    }
  }
  const filter = ' FROM items' + (where.length ? ' WHERE ' + where.join(' AND ') : '')
  const [count, list] = await db.batch<Log & { total: number }>([
    db.prepare(source + ' SELECT COUNT(*) AS total' + filter).bind(...params),
    db
      .prepare(source + ' SELECT *' + filter + ' ORDER BY id DESC LIMIT ? OFFSET ?')
      .bind(...params, pageSize, (page - 1) * pageSize),
  ])
  const data = list.results.map((r) => ({
    id: String(r.id),
    // 預約狀態、改期、備註的時間軸項目；匯出屬一般操作紀錄
    source: r.category === 'appointment' && r.action !== 'appointment.exported' ? 'appointment_log' : 'audit',
    category: r.category,
    resourceType: r.resourceType,
    resourceId: r.target || null,
    action: legacy[r.action] ?? r.action,
    actor: r.displayName ? { id: r.actor, displayName: r.displayName } : null,
    changes: r.details ? JSON.parse(r.details) : null,
    requestId: null,
    createdAt: r.created,
  }))
  return Response.json({ data, meta: { page, pageSize, total: count.results[0].total } })
}

export async function manage(request: Request, db: D1Database, actor: Actor, area: string, parts: string[], q: URLSearchParams) {
  if (actor.role !== 'SUPERVISOR') return forbidden()
  const [id] = parts
  if (parts.length > 1) return notFound()
  if (area === 'users' && request.method === 'PATCH' && id) return changeUser(request, db, actor, id)
  if (request.method !== 'GET') return notFound()
  if (area === 'audit-logs') {
    if (id === 'actors') return ok((await db.prepare('SELECT id,name AS displayName FROM editors ORDER BY name').all()).results)
    return id ? notFound() : logs(db, q)
  }
  if (id) return notFound()
  const term = q.get('q')?.trim().toLowerCase() || ''
  const items = (await db.prepare(users).all<User>()).results.filter(
    (u) =>
      (!q.get('status') || q.get('status') === u.status) &&
      (!q.get('role') || q.get('role') === u.role) &&
      (u.displayName + ' ' + u.email).toLowerCase().includes(term),
  )
  const sort = q.get('sort')
  const field = sort === 'displayName' || sort === 'email' || sort === 'updatedAt' ? sort : 'createdAt'
  items.sort(
    (a, b) =>
      (q.get('order') === 'asc' ? 1 : -1) * (a[field] ?? '').localeCompare(b[field] ?? '', 'zh-TW') || a.id.localeCompare(b.id),
  )
  return pageOf(items, q)
}
