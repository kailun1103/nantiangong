import type { D1Database } from '@cloudflare/workers-types'
import { z } from 'zod'
import { addDays, diffDays, taipeiStartOfDay } from '../../apps/api/src/common/time/taipei-time'
import { buildSlotRange, formatSlotLabel, shiftToDate, toSlotClock } from '../../apps/api/src/modules/slots/slot-time'
import { type Actor, notFound, ok } from './common'
import {
  ACTIVE,
  bookingWindow,
  calendarDate,
  clockTime,
  editConflict,
  fail,
  fieldError,
  isBookable,
  isUuid,
  loadServices,
  optionalText,
  parse,
  record,
  serviceMap,
  serviceUnavailable,
  uuid,
  version,
  type Service,
} from './booking'

// 時段。對應原站 apps/api/src/modules/slots/slots.service.ts。

const SLOT_NOT_FOUND = '找不到此時段'
const ADMIN_LIST_MAX_DAYS = 93
const COPY_MAX_ITEMS = 500
const iso = (d: Date) => d.toISOString()

export interface SlotRow {
  id: string
  starts_at: string
  ends_at: string
  capacity: number
  is_open: number
  internal_note: string | null
  version: number
  created_by: string | null
  created: string
  updated: string
  services: string
  active: number
  total: number
  moved: number
}
// 名額依占用（holds）計算；改期離開的時段由紀錄的第一／最後時段判斷是否固定時間
const slotSql = `SELECT s.*,
  (SELECT json_group_array(service_id) FROM slot_services WHERE slot_id=s.id) AS services,
  (SELECT COUNT(*) FROM holds h JOIN appointments a ON a.id=h.appointment_id WHERE h.slot_id=s.id AND a.status IN ${ACTIVE}) AS active,
  (SELECT COUNT(*) FROM holds WHERE slot_id=s.id) AS total,
  EXISTS(SELECT 1 FROM appointment_logs WHERE from_slot=s.id OR from_end_slot=s.id) AS moved
  FROM slots s`

function toAdminSlot(row: SlotRow, services: Map<string, Service>) {
  const order = [...services.keys()]
  const ids: string[] = JSON.parse(row.services)
  return {
    id: row.id,
    ...toSlotClock(new Date(row.starts_at), new Date(row.ends_at)),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    capacity: row.capacity,
    isOpen: !!row.is_open,
    internalNote: row.internal_note,
    services: ids
      .filter((id) => services.has(id))
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      .map((id) => ({ id, code: services.get(id)!.code, name: services.get(id)!.name })),
    activeCount: row.active,
    remaining: Math.max(0, row.capacity - row.active),
    appointmentCount: row.total,
    timeLocked: row.total > 0 || !!row.moved,
    version: row.version,
    createdAt: row.created,
    updatedAt: row.updated,
  }
}

async function detail(db: D1Database, id: string) {
  const [slots, active, editor] = await db.batch<Record<string, unknown>>([
    db.prepare(slotSql + ' WHERE s.id=?').bind(id),
    db
      .prepare(
        `SELECT a.id,a.reference,a.participant_name,a.status,a.service_id,f.starts_at,l.ends_at,
        (SELECT COUNT(*) FROM holds WHERE appointment_id=a.id) AS held
        FROM appointments a JOIN slots f ON f.id=a.slot_id JOIN slots l ON l.id=a.end_slot_id
        WHERE a.status IN ${ACTIVE} AND EXISTS(SELECT 1 FROM holds WHERE appointment_id=a.id AND slot_id=?)
        ORDER BY a.created,a.id`,
      )
      .bind(id),
    // 最後一次建立或修改此時段的人；複製建立的時段沒有個別紀錄，退回建立者
    db
      .prepare(
        `SELECT e.id,e.name AS displayName FROM editors e WHERE e.id=COALESCE(
        (SELECT actor FROM changes WHERE target=? AND action IN ('slot.created','slot.updated') ORDER BY id DESC LIMIT 1),
        (SELECT created_by FROM slots WHERE id=?))`,
      )
      .bind(id, id),
  ])
  const row = slots.results[0] as unknown as SlotRow | undefined
  if (!row) return null
  const map = await serviceMap(db)
  return {
    ...toAdminSlot(row, map),
    activeAppointments: active.results.map((a) => {
      const clock = toSlotClock(new Date(String(a.starts_at)), new Date(String(a.ends_at)))
      return {
        id: a.id,
        reference: a.reference,
        participantName: a.participant_name,
        status: a.status,
        serviceId: a.service_id,
        serviceName: map.get(String(a.service_id))?.name ?? '',
        startTime: clock.startTime,
        endTime: clock.endTime,
        slotCount: Math.max(1, Number(a.held)),
      }
    }),
    updatedBy: (editor.results[0] as { id: string; displayName: string } | undefined) ?? null,
  }
}
const found = async (db: D1Database, id: string) => {
  const dto = await detail(db, id)
  return dto ? ok(dto) : fail(404, 'NOT_FOUND', SLOT_NOT_FOUND)
}

interface Range {
  startsAt: string
  endsAt: string
}
async function overlapping(db: D1Database, range: Range, exclude: string | null) {
  return (
    await db
      .prepare('SELECT id,starts_at,ends_at FROM slots WHERE starts_at<? AND ends_at>? AND id IS NOT ? ORDER BY starts_at,id')
      .bind(range.endsAt, range.startsAt, exclude)
      .all<{ id: string; starts_at: string; ends_at: string }>()
  ).results
}
const label = (s: { starts_at: string; ends_at: string }) => formatSlotLabel(new Date(s.starts_at), new Date(s.ends_at))
function overlapError(conflicts: Array<{ starts_at: string; ends_at: string }>) {
  const labels = conflicts.map(label).join('、')
  const message = labels ? `此時間與既有時段重疊：${labels}` : '此時間與既有時段重疊'
  return fail(409, 'SLOT_OVERLAP', message, { startTime: [message] })
}
const isOverlap = (e: unknown) => String(e).includes('SLOT_OVERLAP')

// ---- 公開 /slots ----

const publicQuery = z.object({
  serviceId: uuid('服務識別碼格式不正確'),
  from: calendarDate.optional(),
  to: calendarDate.optional(),
})
export async function publicSlots(db: D1Database, q: URLSearchParams) {
  const input = parse(publicQuery, Object.fromEntries(q))
  if ('error' in input) return input.error
  const query = input.data
  if (query.from && query.to && query.from > query.to) return fieldError('to', '結束日期不可早於開始日期')
  const service = (await loadServices(db)).find((s) => s.id === query.serviceId)
  if (!service) return fail(404, 'NOT_FOUND', '找不到此服務')
  if (!isBookable(service)) return serviceUnavailable()
  const now = new Date()
  const window = await bookingWindow(db, now)
  const base = { serviceId: service.id, window }
  const from = query.from && query.from > window.from ? query.from : window.from
  const to = query.to && query.to < window.to ? query.to : window.to
  if (from > to) return ok({ ...base, slots: [] })
  const rows = (
    await db
      .prepare(
        `SELECT s.id,s.starts_at,s.ends_at,s.capacity,s.is_open,
        (SELECT COUNT(*) FROM holds h JOIN appointments a ON a.id=h.appointment_id WHERE h.slot_id=s.id AND a.status IN ${ACTIVE}) AS active
        FROM slots s WHERE s.starts_at>=? AND s.starts_at<? AND s.starts_at>?
        AND EXISTS(SELECT 1 FROM slot_services WHERE slot_id=s.id AND service_id=?) ORDER BY s.starts_at,s.id`,
      )
      .bind(iso(taipeiStartOfDay(from)), iso(taipeiStartOfDay(addDays(to, 1))), iso(now), service.id)
      .all<SlotRow>()
  ).results
  return ok({
    ...base,
    slots: rows.map((s) => {
      const remaining = s.is_open ? Math.max(0, s.capacity - s.active) : 0
      return {
        id: s.id,
        ...toSlotClock(new Date(s.starts_at), new Date(s.ends_at)),
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        remaining,
        status: !s.is_open ? 'CLOSED' : remaining === 0 ? 'FULL' : 'AVAILABLE',
      }
    }),
  })
}

// ---- 後台 /admin/slots ----

const serviceIds = z
  .array(uuid('服務識別碼格式不正確'), { error: '請選擇接受的服務' })
  .min(1, '請至少選擇一項服務')
  .max(50, '服務數量過多')
  .refine((ids) => new Set(ids).size === ids.length, '服務不可重複')
const capacity = z.int({ error: '名額必須是整數' }).min(1, '名額至少為 1').max(99, '名額不可超過 99')
const note = optionalText(500, '內部說明')
const createSchema = z.object({
  date: calendarDate,
  startTime: clockTime,
  endTime: clockTime,
  capacity: capacity.optional(),
  isOpen: z.boolean({ error: '開放狀態必須是 true 或 false' }).optional(),
  serviceIds,
  internalNote: note.optional(),
})
const updateSchema = z.object({
  expectedVersion: version,
  date: calendarDate.optional(),
  startTime: clockTime.optional(),
  endTime: clockTime.optional(),
  capacity: capacity.optional(),
  isOpen: z.boolean({ error: '開放狀態必須是 true 或 false' }).optional(),
  serviceIds: serviceIds.optional(),
  internalNote: note.optional(),
})
const copySchema = z.object({
  sourceSlotIds: z
    .array(uuid('時段識別碼格式不正確'), { error: '請選擇要複製的時段' })
    .min(1, '請至少選擇一個時段')
    .max(50, '一次最多複製 50 個時段')
    .refine((ids) => new Set(ids).size === ids.length, '時段不可重複'),
  targetDates: z
    .array(calendarDate, { error: '請選擇目標日期' })
    .min(1, '請至少選擇一個日期')
    .max(62, '一次最多 62 個日期')
    .refine((dates) => new Set(dates).size === dates.length, '日期不可重複'),
  dryRun: z.boolean({ error: 'dryRun 必須是 true 或 false' }),
})
const listSchema = z.object({ from: calendarDate, to: calendarDate, serviceId: uuid('服務識別碼格式不正確').optional() })

async function list(db: D1Database, q: URLSearchParams) {
  const input = parse(listSchema, Object.fromEntries(q))
  if ('error' in input) return input.error
  const { from, to, serviceId } = input.data
  if (from > to) return fieldError('to', '結束日期不可早於開始日期')
  if (diffDays(from, to) >= ADMIN_LIST_MAX_DAYS) return fieldError('to', `日期區間最長 ${ADMIN_LIST_MAX_DAYS} 天`)
  const rows = (
    await db
      .prepare(
        slotSql +
          ` WHERE s.starts_at>=? AND s.starts_at<?
          AND (? IS NULL OR EXISTS(SELECT 1 FROM slot_services WHERE slot_id=s.id AND service_id=?))
          ORDER BY s.starts_at,s.id LIMIT 2000`,
      )
      .bind(iso(taipeiStartOfDay(from)), iso(taipeiStartOfDay(addDays(to, 1))), serviceId ?? null, serviceId ?? null)
      .all<SlotRow>()
  ).results
  const services = await serviceMap(db)
  return ok(rows.map((row) => toAdminSlot(row, services)))
}

async function create(request: Request, db: D1Database, actor: Actor) {
  const input = parse(createSchema, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  const range = buildSlotRange(dto.date, dto.startTime, dto.endTime)
  if (!range) return fieldError('endTime', '結束時間必須晚於開始時間')
  if (range.startsAt.getTime() <= Date.now()) return fieldError('startTime', '不能建立已開始的時段')
  const known = new Set((await loadServices(db)).map((s) => s.id))
  if (dto.serviceIds.some((id) => !known.has(id))) return fieldError('serviceIds', '包含不存在的服務')
  const target = { startsAt: iso(range.startsAt), endsAt: iso(range.endsAt) }
  const conflicts = await overlapping(db, target, null)
  if (conflicts.length) return overlapError(conflicts)
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const slot = { capacity: dto.capacity ?? 1, isOpen: dto.isOpen ?? true }
  try {
    await db.batch([
      db
        .prepare(
          'INSERT INTO slots(id,starts_at,ends_at,capacity,is_open,internal_note,created_by,created,updated) VALUES(?,?,?,?,?,?,?,?,?)',
        )
        .bind(id, target.startsAt, target.endsAt, slot.capacity, Number(slot.isOpen), dto.internalNote ?? null, actor.id, now, now),
      record(db, actor, 'slot.created', id, {
        startsAt: { from: null, to: target.startsAt },
        endsAt: { from: null, to: target.endsAt },
        capacity: { from: null, to: slot.capacity },
        isOpen: { from: null, to: slot.isOpen },
        serviceIds: { from: null, to: [...dto.serviceIds].sort() },
      }),
      db.prepare('INSERT INTO slot_services(slot_id,service_id) SELECT ?,value FROM json_each(?)').bind(id, JSON.stringify(dto.serviceIds)),
    ])
  } catch (e) {
    if (isOverlap(e)) return overlapError(await overlapping(db, target, null))
    throw e
  }
  return found(db, id)
}

async function update(request: Request, db: D1Database, actor: Actor, id: string) {
  const input = parse(updateSchema, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  const slot = (await db.prepare(slotSql + ' WHERE s.id=?').bind(id).first<SlotRow>()) ?? null
  if (!slot) return fail(404, 'NOT_FOUND', SLOT_NOT_FOUND)
  if (slot.version !== dto.expectedVersion) return editConflict()
  const changes: Record<string, { from: unknown; to: unknown }> = {}
  const next = { startsAt: slot.starts_at, endsAt: slot.ends_at, capacity: slot.capacity, isOpen: !!slot.is_open, note: slot.internal_note }

  // 時間：有任何預約紀錄後固定
  if (dto.date !== undefined || dto.startTime !== undefined || dto.endTime !== undefined) {
    const clock = toSlotClock(new Date(slot.starts_at), new Date(slot.ends_at))
    const range = buildSlotRange(dto.date ?? clock.date, dto.startTime ?? clock.startTime, dto.endTime ?? clock.endTime)
    if (!range) return fieldError('endTime', '結束時間必須晚於開始時間')
    const target = { startsAt: iso(range.startsAt), endsAt: iso(range.endsAt) }
    if (target.startsAt !== slot.starts_at || target.endsAt !== slot.ends_at) {
      const history = await db
        .prepare(
          `SELECT EXISTS(SELECT 1 FROM holds WHERE slot_id=?1) OR EXISTS(SELECT 1 FROM appointment_logs
          WHERE from_slot=?1 OR to_slot=?1 OR from_end_slot=?1 OR to_end_slot=?1) AS used`,
        )
        .bind(id)
        .first<number>('used')
      if (history) return fieldError('startTime', '此時段已有預約紀錄，起訖時間不能修改；請改用預約改期')
      if (range.startsAt.getTime() <= Date.now()) return fieldError('startTime', '不能改到已開始的時間')
      const conflicts = await overlapping(db, target, id)
      if (conflicts.length) return overlapError(conflicts)
      Object.assign(next, target)
      changes.startsAt = { from: slot.starts_at, to: target.startsAt }
      changes.endsAt = { from: slot.ends_at, to: target.endsAt }
    }
  }
  // 名額：不得低於目前有效預約數（觸發器在寫入時再次確認）
  if (dto.capacity !== undefined && dto.capacity !== slot.capacity) {
    if (dto.capacity < slot.active) return fieldError('capacity', `名額不可低於目前有效預約數（${slot.active} 筆）`)
    next.capacity = dto.capacity
    changes.capacity = { from: slot.capacity, to: dto.capacity }
  }
  // 開關：關閉只停止新申請，既有預約保留
  if (dto.isOpen !== undefined && dto.isOpen !== !!slot.is_open) {
    next.isOpen = dto.isOpen
    changes.isOpen = { from: !!slot.is_open, to: dto.isOpen }
  }
  if (dto.internalNote !== undefined && dto.internalNote !== slot.internal_note) {
    next.note = dto.internalNote
    changes.internalNote = { from: slot.internal_note, to: dto.internalNote }
  }
  const current: string[] = JSON.parse(slot.services)
  let removed: string[] = []
  let added: string[] = []
  if (dto.serviceIds !== undefined) {
    removed = current.filter((s) => !dto.serviceIds!.includes(s))
    added = dto.serviceIds.filter((s) => !current.includes(s))
    if (added.length) {
      const known = new Set((await loadServices(db)).map((s) => s.id))
      if (added.some((s) => !known.has(s))) return fieldError('serviceIds', '包含不存在的服務')
    }
    if (removed.length) {
      const affected = (
        await db
          .prepare(
            `SELECT a.reference FROM appointments a WHERE a.status IN ${ACTIVE}
            AND a.service_id IN (SELECT value FROM json_each(?)) AND EXISTS(SELECT 1 FROM holds WHERE appointment_id=a.id AND slot_id=?)
            ORDER BY a.created,a.id`,
          )
          .bind(JSON.stringify(removed), id)
          .all<{ reference: string }>()
      ).results
      if (affected.length)
        return fieldError(
          'serviceIds',
          `要移除的服務仍有 ${affected.length} 筆有效預約（${affected.map((a) => a.reference).join('、')}），請先改期或取消`,
        )
    }
    if (removed.length || added.length) changes.serviceIds = { from: [...current].sort(), to: [...dto.serviceIds].sort() }
  }
  if (!Object.keys(changes).length) return found(db, id)

  // 同一交易內每個寫入都帶相同前提（版本未變、要移除的服務沒有新的有效預約），任何一項不符就全部不寫入。
  const guard = `(SELECT version FROM slots WHERE id=?)=? AND NOT EXISTS(SELECT 1 FROM appointments a
    WHERE a.status IN ${ACTIVE} AND a.service_id IN (SELECT value FROM json_each(?))
    AND EXISTS(SELECT 1 FROM holds WHERE appointment_id=a.id AND slot_id=?))`
  const guardArgs = [id, slot.version, JSON.stringify(removed), id]
  const now = new Date().toISOString()
  try {
    const results = await db.batch([
      db
        .prepare(`DELETE FROM slot_services WHERE slot_id=? AND service_id IN (SELECT value FROM json_each(?)) AND ${guard}`)
        .bind(id, JSON.stringify(removed), ...guardArgs),
      db
        .prepare(`INSERT INTO slot_services(slot_id,service_id) SELECT ?,value FROM json_each(?) WHERE ${guard}`)
        .bind(id, JSON.stringify(added), ...guardArgs),
      db
        .prepare(
          `UPDATE slots SET starts_at=?,ends_at=?,capacity=?,is_open=?,internal_note=?,version=version+1,updated=?
          WHERE id=? AND ${guard}`,
        )
        .bind(next.startsAt, next.endsAt, next.capacity, Number(next.isOpen), next.note, now, id, ...guardArgs),
      db
        .prepare('INSERT INTO changes(actor,action,target,created,details) SELECT ?,?,?,?,? WHERE changes()=1')
        .bind(actor.id, 'slot.updated', id, now, JSON.stringify(changes)),
    ])
    if (!results[2].meta.changes) return editConflict()
  } catch (e) {
    if (isOverlap(e)) return overlapError(await overlapping(db, { startsAt: next.startsAt, endsAt: next.endsAt }, id))
    if (String(e).includes('CAPACITY_BELOW_ACTIVE')) return fieldError('capacity', '名額不可低於目前有效預約數')
    throw e
  }
  return found(db, id)
}

// 複製選定時段的設定到多個日期；衝突項目逐項回報，其餘一次建立
async function copy(request: Request, db: D1Database, actor: Actor, attempt = 0, body?: unknown): Promise<Response> {
  body ??= await request.json()
  const input = parse(copySchema, body)
  if ('error' in input) return input.error
  const dto = input.data
  const targetDates = [...new Set(dto.targetDates)].sort()
  if (dto.sourceSlotIds.length * targetDates.length > COPY_MAX_ITEMS)
    return fieldError('targetDates', `一次最多產生 ${COPY_MAX_ITEMS} 個時段，請減少時段或日期`)
  const sources = (
    await db
      .prepare('SELECT id,starts_at,ends_at FROM slots WHERE id IN (SELECT value FROM json_each(?)) ORDER BY starts_at,id')
      .bind(JSON.stringify(dto.sourceSlotIds))
      .all<{ id: string; starts_at: string; ends_at: string }>()
  ).results
  if (sources.length !== dto.sourceSlotIds.length) return fieldError('sourceSlotIds', '包含不存在的時段')
  const planned = targetDates
    .flatMap((targetDate) =>
      sources.map((source) => {
        const r = shiftToDate(new Date(source.starts_at), new Date(source.ends_at), targetDate)
        return { source, targetDate, startsAt: iso(r.startsAt), endsAt: iso(r.endsAt) }
      }),
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.source.id.localeCompare(b.source.id))
  const last = planned.reduce((max, p) => (p.endsAt > max ? p.endsAt : max), '')
  const existing = planned.length ? await overlapping(db, { startsAt: planned[0].startsAt, endsAt: last }, null) : []
  const overlaps = (a: Range, b: Range) => a.startsAt < b.endsAt && b.startsAt < a.endsAt
  const now = new Date().toISOString()
  const accepted: Array<Range & { id: string | null }> = []
  const create: Array<{ id: string; src: string; s: string; e: string }> = []
  const items = planned.map((p) => {
    const base = {
      sourceSlotId: p.source.id,
      targetDate: p.targetDate,
      ...(({ startTime, endTime }) => ({ startTime, endTime }))(toSlotClock(new Date(p.startsAt), new Date(p.endsAt))),
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      conflictSlotIds: [] as string[],
      createdSlotId: null as string | null,
    }
    if (p.startsAt <= now) return { ...base, status: 'INVALID', message: '時間已過，不能建立' }
    const conflicts = existing.filter((s) => overlaps({ startsAt: s.starts_at, endsAt: s.ends_at }, p))
    if (conflicts.length)
      return {
        ...base,
        status: 'CONFLICT',
        message: `與既有時段重疊：${conflicts.map(label).join('、')}`,
        conflictSlotIds: conflicts.map((s) => s.id),
      }
    const siblings = accepted.filter((r) => overlaps(r, p))
    if (siblings.length)
      return {
        ...base,
        status: 'CONFLICT',
        message: '與本次複製的其他時段重疊',
        conflictSlotIds: siblings.flatMap((s) => (s.id ? [s.id] : [])),
      }
    const id = dto.dryRun ? null : crypto.randomUUID()
    accepted.push({ startsAt: p.startsAt, endsAt: p.endsAt, id })
    if (!id) return { ...base, status: 'READY', message: null }
    create.push({ id, src: p.source.id, s: p.startsAt, e: p.endsAt })
    return { ...base, status: 'CREATED', message: null, createdSlotId: id }
  })
  if (!dto.dryRun) {
    // 每 100 筆一個 statement，維持 D1 單一 statement 的大小限制；全部放在同一交易
    const statements = []
    for (let i = 0; i < create.length; i += 100) {
      const chunk = JSON.stringify(create.slice(i, i + 100))
      statements.push(
        db
          .prepare(
            `INSERT INTO slots(id,starts_at,ends_at,capacity,is_open,internal_note,created_by,created,updated)
            SELECT json_extract(j.value,'$.id'),json_extract(j.value,'$.s'),json_extract(j.value,'$.e'),
            src.capacity,src.is_open,src.internal_note,?,?,? FROM json_each(?) j JOIN slots src ON src.id=json_extract(j.value,'$.src')`,
          )
          .bind(actor.id, now, now, chunk),
        db
          .prepare(
            `INSERT INTO slot_services(slot_id,service_id) SELECT json_extract(j.value,'$.id'),ss.service_id
            FROM json_each(?) j JOIN slot_services ss ON ss.slot_id=json_extract(j.value,'$.src')`,
          )
          .bind(chunk),
      )
    }
    const failed = items.length - create.length
    statements.push(
      record(db, actor, 'slot.copied', '', {
        sourceSlotIds: dto.sourceSlotIds,
        targetDates,
        createdSlotIds: create.map((c) => c.id),
        failedCount: failed,
      }),
    )
    try {
      await db.batch(statements)
    } catch (e) {
      // 其他人同時建立了重疊的時段：整批未寫入，重新比對一次
      if (isOverlap(e) && attempt === 0) return copy(request, db, actor, 1, body)
      if (isOverlap(e)) return fail(409, 'SLOT_OVERLAP', '其他人剛建立了重疊的時段，請重新預覽後再複製')
      throw e
    }
  }
  const okCount = items.filter((i) => i.status === 'READY' || i.status === 'CREATED').length
  return ok({ dryRun: dto.dryRun, items, okCount, failedCount: items.length - okCount })
}

export async function adminSlots(request: Request, db: D1Database, actor: Actor, parts: string[], q: URLSearchParams) {
  const [id] = parts
  if (parts.length > 1) return notFound()
  const method = request.method
  if (!id) {
    if (method === 'GET') return list(db, q)
    if (method === 'POST') return create(request, db, actor)
    return notFound()
  }
  if (id === 'copy') return method === 'POST' ? copy(request, db, actor) : notFound()
  if (!isUuid(id)) return fail(404, 'NOT_FOUND', SLOT_NOT_FOUND)
  if (method === 'GET') return found(db, id.toLowerCase())
  if (method === 'PATCH') return update(request, db, actor, id.toLowerCase())
  return notFound()
}
