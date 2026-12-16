import type { D1Database } from '@cloudflare/workers-types'
import { z } from 'zod'
import { addDays, diffDays, taipeiStartOfDay, toTaipeiDateString } from '../../apps/api/src/common/time/taipei-time'
import { buildSlotRange, toTaipeiClock } from '../../apps/api/src/modules/slots/slot-time'
import { type Actor, audit, notFound, ok } from './common'
import { calendarDate, clockTime, editConflict, fail, fieldError, isUuid, optionalText, parse, version } from './booking'

// 內部行程（後台行事曆用，不公開）。對應原站 /admin/internal-schedules。
// 與內部行程重疊的時間不能建立或移入時段；既有時段不受影響。

const NOT_FOUND = '找不到此內部行程'
const LIST_MAX_DAYS = 93
const iso = (d: Date) => d.toISOString()

export interface ScheduleRow {
  id: string
  title: string
  note: string | null
  all_day: number
  starts_at: string
  ends_at: string
  version: number
  created: string
  updated: string
}

function toDto(row: ScheduleRow) {
  const allDay = !!row.all_day
  const startsAt = new Date(row.starts_at)
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    allDay,
    date: toTaipeiDateString(startsAt),
    startTime: allDay ? null : toTaipeiClock(startsAt),
    endTime: allDay ? null : toTaipeiClock(new Date(row.ends_at)),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    version: row.version,
    createdAt: row.created,
    updatedAt: row.updated,
  }
}

// 「{標題} {HH:mm–HH:mm | 整天}」，時段被擋下時的訊息用
export function scheduleLabel(row: Pick<ScheduleRow, 'title' | 'all_day' | 'starts_at' | 'ends_at'>) {
  const time = row.all_day ? '整天' : `${toTaipeiClock(new Date(row.starts_at))}–${toTaipeiClock(new Date(row.ends_at))}`
  return `${row.title} ${time}`
}

// 與 [startsAt, endsAt) 重疊的內部行程（前後相接不算重疊）
export async function overlappingSchedules(db: D1Database, range: { startsAt: string; endsAt: string }) {
  return (
    await db
      .prepare('SELECT * FROM internal_schedules WHERE starts_at<? AND ends_at>? ORDER BY starts_at,id')
      .bind(range.endsAt, range.startsAt)
      .all<ScheduleRow>()
  ).results
}

const title = z
  .string({ error: '請輸入名稱' })
  .transform((s) => s.trim().normalize('NFC'))
  .refine((s) => s.length > 0, '請輸入名稱')
  .refine((s) => [...s].length <= 60, '名稱不可超過 60 字')
const note = optionalText(500, '備註')
const time = clockTime.nullable().optional()
const allDay = z.boolean({ error: '整天設定必須是 true 或 false' })
const createSchema = z.object({ title, note: note.optional(), date: calendarDate, allDay, startTime: time, endTime: time })
const updateSchema = z.object({
  expectedVersion: version,
  title: title.optional(),
  note: note.optional(),
  date: calendarDate.optional(),
  allDay: allDay.optional(),
  startTime: time,
  endTime: time,
})
const listSchema = z.object({ from: calendarDate, to: calendarDate })

// 整天：台北當日 00:00 到次日 00:00；有時間：兩個時間都要有且結束晚於開始
function toRange(date: string, isAllDay: boolean, startTime?: string | null, endTime?: string | null) {
  if (isAllDay) return { range: { startsAt: iso(taipeiStartOfDay(date)), endsAt: iso(taipeiStartOfDay(addDays(date, 1))) } }
  if (!startTime || !endTime) {
    const fieldErrors: Record<string, string[]> = {}
    if (!startTime) fieldErrors.startTime = ['請選擇開始時間']
    if (!endTime) fieldErrors.endTime = ['請選擇結束時間']
    return { error: fail(400, 'VALIDATION_ERROR', Object.values(fieldErrors)[0][0], fieldErrors) }
  }
  const r = buildSlotRange(date, startTime, endTime)
  if (!r) return { error: fieldError('endTime', '結束時間必須晚於開始時間') }
  return { range: { startsAt: iso(r.startsAt), endsAt: iso(r.endsAt) } }
}

const load = (db: D1Database, id: string) => db.prepare('SELECT * FROM internal_schedules WHERE id=?').bind(id).first<ScheduleRow>()
const missing = () => fail(404, 'NOT_FOUND', NOT_FOUND)

async function list(db: D1Database, q: URLSearchParams) {
  const input = parse(listSchema, Object.fromEntries(q))
  if ('error' in input) return input.error
  const { from, to } = input.data
  if (from > to) return fieldError('to', '結束日期不可早於開始日期')
  if (diffDays(from, to) >= LIST_MAX_DAYS) return fieldError('to', `日期區間最長 ${LIST_MAX_DAYS} 天`)
  const rows = await overlappingSchedules(db, {
    startsAt: iso(taipeiStartOfDay(from)),
    endsAt: iso(taipeiStartOfDay(addDays(to, 1))),
  })
  return ok(rows.map(toDto))
}

async function create(request: Request, db: D1Database, actor: Actor) {
  const input = parse(createSchema, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  const target = toRange(dto.date, dto.allDay, dto.startTime, dto.endTime)
  if ('error' in target) return target.error
  const { range } = target
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const note = dto.note ?? null
  await db.batch([
    db
      .prepare(
        'INSERT INTO internal_schedules(id,title,note,all_day,starts_at,ends_at,created_by,created,updated) VALUES(?,?,?,?,?,?,?,?,?)',
      )
      .bind(id, dto.title, note, Number(dto.allDay), range.startsAt, range.endsAt, actor.id, now, now),
    audit(db, actor, 'internal_schedule.created', id, {
      title: { from: null, to: dto.title },
      note: { from: null, to: note },
      allDay: { from: null, to: dto.allDay },
      startsAt: { from: null, to: range.startsAt },
      endsAt: { from: null, to: range.endsAt },
    }),
  ])
  return Response.json({ data: toDto((await load(db, id))!) }, { status: 201 })
}

async function update(request: Request, db: D1Database, actor: Actor, id: string) {
  const input = parse(updateSchema, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  const row = await load(db, id)
  if (!row) return missing()
  if (row.version !== dto.expectedVersion) return editConflict()
  const current = toDto(row)
  const isAllDay = dto.allDay ?? current.allDay
  // 改成有時間：沒給的時間沿用原本的（原本是整天就沒有可沿用的時間）
  const target = toRange(dto.date ?? current.date, isAllDay, dto.startTime ?? current.startTime, dto.endTime ?? current.endTime)
  if ('error' in target) return target.error
  const next = {
    title: dto.title ?? row.title,
    note: dto.note !== undefined ? dto.note : row.note,
    allDay: isAllDay,
    startsAt: target.range.startsAt,
    endsAt: target.range.endsAt,
  }
  const before = { title: row.title, note: row.note, allDay: current.allDay, startsAt: row.starts_at, endsAt: row.ends_at }
  const changes: Record<string, { from: unknown; to: unknown }> = {}
  for (const key of Object.keys(next) as Array<keyof typeof next>) {
    if (next[key] !== before[key]) changes[key] = { from: before[key], to: next[key] }
  }
  // 值沒有變化時不遞增版本、不寫紀錄
  if (!Object.keys(changes).length) return ok(current)
  const [updated] = await db.batch([
    db
      .prepare(
        `UPDATE internal_schedules SET title=?,note=?,all_day=?,starts_at=?,ends_at=?,version=version+1,updated=?
        WHERE id=? AND version=?`,
      )
      .bind(next.title, next.note, Number(next.allDay), next.startsAt, next.endsAt, new Date().toISOString(), id, row.version),
    audit(db, actor, 'internal_schedule.updated', id, changes),
  ])
  if (!updated.meta.changes) return editConflict()
  return ok(toDto((await load(db, id))!))
}

async function remove(db: D1Database, actor: Actor, id: string, q: URLSearchParams) {
  const expected = q.get('expectedVersion') ?? ''
  if (!/^\d{1,9}$/.test(expected) || Number(expected) < 1) return fieldError('expectedVersion', '版本必須是正整數')
  const row = await load(db, id)
  if (!row) return missing()
  if (row.version !== Number(expected)) return editConflict()
  const [deleted] = await db.batch([
    db.prepare('DELETE FROM internal_schedules WHERE id=? AND version=?').bind(id, row.version),
    audit(db, actor, 'internal_schedule.deleted', id, {
      title: { from: row.title, to: null },
      note: { from: row.note, to: null },
      allDay: { from: !!row.all_day, to: null },
      startsAt: { from: row.starts_at, to: null },
      endsAt: { from: row.ends_at, to: null },
    }),
  ])
  if (!deleted.meta.changes) return (await load(db, id)) ? editConflict() : missing()
  return new Response(null, { status: 204 })
}

export async function internalSchedules(request: Request, db: D1Database, actor: Actor, parts: string[], q: URLSearchParams) {
  const [id] = parts
  if (parts.length > 1) return notFound()
  const method = request.method
  if (!id) {
    if (method === 'GET') return list(db, q)
    if (method === 'POST') return create(request, db, actor)
    return notFound()
  }
  if (!isUuid(id)) return missing()
  const key = id.toLowerCase()
  if (method === 'GET') {
    const row = await load(db, key)
    return row ? ok(toDto(row)) : missing()
  }
  if (method === 'PATCH') return update(request, db, actor, key)
  if (method === 'DELETE') return remove(db, actor, key, q)
  return notFound()
}
