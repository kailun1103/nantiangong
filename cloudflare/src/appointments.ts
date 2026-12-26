import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types'
import { z } from 'zod'
import { addDays, formatTaipeiDateTime, taipeiStartOfDay, taipeiToday, toTaipeiDateString } from '../../apps/api/src/common/time/taipei-time'
import { toSlotClock } from '../../apps/api/src/modules/slots/slot-time'
import { normalizePhone, normalizePhoneDigits } from '../../apps/api/src/modules/appointments/phone'
import { buildCsv } from '../../apps/api/src/modules/appointments/csv'
import { ERASED_HASH, ERASED_NAME, retentionCutoff } from '../../apps/api/src/modules/appointments/retention'
import { type Actor, digest, forbidden, notFound, ok, pagination } from './common'
import {
  ACTIVE,
  STATUSES,
  bookableSql,
  bookingWindow,
  calendarDate,
  editConflict,
  fail,
  fieldError,
  inWindow,
  isActive,
  isBookable,
  isUuid,
  loadServices,
  multiSlotSql,
  optionalText,
  parse,
  record,
  serviceMap,
  serviceUnavailable,
  slotClosed,
  slotFull,
  uuid,
  version,
  type Service,
  type Status,
} from './booking'

// 預約申請與後台處理。對應原站 apps/api/src/modules/appointments。
// 原站在交易中依序鎖服務、時段、預約；這裡把讀取後的檢查條件寫進同一個 D1 batch 的 WHERE，
// 名額由 holds 的觸發器把關，任何一項不符時整批不寫入。

const NOT_FOUND = '找不到此預約'
const OVERDUE_MS = 24 * 60 * 60 * 1000
const SLOT_COUNT_MAX = 24
const EXPORT_ROW_LIMIT = 5000
const TARGETS = ['CONFIRMED', 'COMPLETED', 'CANCELLED', 'REJECTED'] as const
type Target = (typeof TARGETS)[number]
const LABELS: Record<Status, string> = {
  PENDING: '待確認',
  CONFIRMED: '已確認',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REJECTED: '不受理',
}
const RUN_MESSAGES = {
  incomplete: '從所選時段開始沒有足夠的連續時段，請減少時數或重新選擇',
  service: '所選時間中有時段不提供此服務，請減少時數或重新選擇',
  closed: '所選時間中有時段已暫停受理，請減少時數或重新選擇',
  window: '所選時間超出開放申請的日期範圍，請減少時數或重新選擇',
  full: '所選時間中有時段已額滿，請減少時數或重新選擇',
}

// ---- 連續時段 ----

interface RunSlot {
  id: string
  starts_at: string
  ends_at: string
  capacity: number
  is_open: number
  accepts: number
  // 其他預約占用的數量（改期時扣除這筆自己的占用）
  active: number
}
// 從第一個時段起依時間順序取 count 個時段，只保留前後相接、與第一個時段同一個台北日期的部分。
// 回傳長度小於 count 表示後面沒有足夠的連續時段；第一個時段不存在時回空陣列。
async function loadRun(db: D1Database, firstId: string, count: number, serviceId: string, exclude: string | null) {
  const rows = (
    await db
      .prepare(
        `SELECT s.id,s.starts_at,s.ends_at,s.capacity,s.is_open,
        EXISTS(SELECT 1 FROM slot_services WHERE slot_id=s.id AND service_id=?) AS accepts,
        (SELECT COUNT(*) FROM holds h JOIN appointments a ON a.id=h.appointment_id
          WHERE h.slot_id=s.id AND a.status IN ${ACTIVE} AND a.id IS NOT ?) AS active
        FROM slots s WHERE s.starts_at>=(SELECT starts_at FROM slots WHERE id=?) ORDER BY s.starts_at,s.id LIMIT ?`,
      )
      .bind(serviceId, exclude, firstId, count)
      .all<RunSlot>()
  ).results
  const run: RunSlot[] = []
  for (const row of rows) {
    const previous = run.at(-1)
    if (previous === undefined ? row.id !== firstId : row.starts_at !== previous.ends_at) break
    // 不跨過台北的午夜：一筆預約的時間都在同一天
    if (run[0] && toTaipeiDateString(new Date(row.starts_at)) !== toTaipeiDateString(new Date(run[0].starts_at))) break
    run.push(row)
  }
  return run
}
// 寫入時確認時段的起訖仍與讀取時相同、接受此服務，且（未占用的時段）仍開放、尚未開始
function runGuard(run: RunSlot[], serviceId: string, now: string, heldBy: string | null) {
  return {
    sql: `(SELECT COUNT(*) FROM slots s JOIN json_each(?) j ON s.id=json_extract(j.value,'$.id')
      AND s.starts_at=json_extract(j.value,'$.s') AND s.ends_at=json_extract(j.value,'$.e')
      WHERE EXISTS(SELECT 1 FROM slot_services WHERE slot_id=s.id AND service_id=?)
      AND ((s.is_open=1 AND s.starts_at>?) OR s.id IN (SELECT slot_id FROM holds WHERE appointment_id=?)))=?`,
    args: [JSON.stringify(run.map((s) => ({ id: s.id, s: s.starts_at, e: s.ends_at }))), serviceId, now, heldBy, run.length],
  }
}

// ---- 申請內容 ----

const createSchema = z.object({
  serviceId: uuid('請選擇服務'),
  slotId: uuid('請選擇時段'),
  slotCount: z
    .int({ error: '時段數必須是整數' })
    .min(1, '至少要預約一個時段')
    .max(SLOT_COUNT_MAX, `一次最多預約 ${SLOT_COUNT_MAX} 個時段`)
    .optional(),
  participantName: z
    .string({ error: '請輸入姓名' })
    .transform((s) => s.trim().normalize('NFC'))
    .refine((s) => s.length > 0, '請輸入姓名')
    .refine((s) => [...s].length <= 30, '姓名不可超過 30 字'),
  phone: z.string({ error: '請輸入聯絡電話' }).max(30, '電話格式不正確'),
  lineId: optionalText(50, 'LINE ID').optional(),
  note: optionalText(300, '備註').optional(),
})

// 與原站相同的 request_hash：固定欄位順序，時段數只在大於 1 時加在最後
async function requestHash(r: {
  serviceId: string
  slotId: string
  slotCount: number
  participantName: string
  phone: string
  lineId: string | null
  note: string | null
}) {
  const canonical = JSON.stringify([
    'appointment-request:v1',
    r.serviceId,
    r.slotId,
    r.participantName,
    r.phone,
    r.lineId,
    r.note,
    ...(r.slotCount > 1 ? [r.slotCount] : []),
  ])
  return digest(new TextEncoder().encode(canonical))
}
// 申請編號：NT + 台北申請日 YYMMDD + '-' + 5 碼（排除易混淆字元）。只供辨識，不是查閱憑證
function reference(now: Date) {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
  const bytes = crypto.getRandomValues(new Uint8Array(5))
  return 'NT' + toTaipeiDateString(now).replaceAll('-', '').slice(2) + '-' + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}
const replay = (row: { request_hash: string; receipt: string }, hash: string) =>
  row.request_hash === hash
    ? Response.json({ data: JSON.parse(row.receipt) }, { status: 201 })
    : fail(409, 'IDEMPOTENCY_CONFLICT', '此請求識別碼已用於不同內容，請重新送出')
const byKey = (db: D1Database, key: string) =>
  db.prepare('SELECT request_hash,receipt FROM appointments WHERE idempotency_key=?').bind(key).first<{ request_hash: string; receipt: string }>()

// 讀取目前狀態並逐項檢查；通過時回傳可寫入的時段，否則回傳錯誤回應
async function checkCreate(db: D1Database, service: Service | undefined, slotId: string, count: number, now: Date) {
  const multi = count > 1
  if (!service || !isBookable(service)) return { error: serviceUnavailable() }
  if (multi && !service.allowMultiSlot) return { error: fieldError('slotCount', '此服務一次只能預約一個時段') }
  const run = await loadRun(db, slotId, count, service.id, null)
  if (!run.length) return { error: slotClosed('此時段不存在或已不開放申請，請重新選擇') }
  if (run.length < count) return { error: slotClosed(RUN_MESSAGES.incomplete) }
  const window = await bookingWindow(db, now)
  for (const slot of run) {
    if (!slot.accepts) return { error: slotClosed(multi ? RUN_MESSAGES.service : '此時段不提供所選服務，請重新選擇') }
    if (!slot.is_open) return { error: slotClosed(multi ? RUN_MESSAGES.closed : undefined) }
    if (!inWindow(slot.starts_at, window, now))
      return { error: slotClosed(multi ? RUN_MESSAGES.window : '此時段不在開放申請的日期範圍內，請重新選擇') }
    if (slot.active >= slot.capacity) return { error: slotFull(multi ? RUN_MESSAGES.full : undefined) }
  }
  return { run }
}

export async function createAppointment(request: Request, db: D1Database, actor: Actor) {
  const key = request.headers.get('Idempotency-Key')?.trim().toLowerCase() ?? ''
  if (!isUuid(key)) return fail(400, 'BAD_REQUEST', '缺少或格式錯誤的 Idempotency-Key（需為 UUID）')
  const input = parse(createSchema, await request.json())
  if ('error' in input) return input.error
  const phone = normalizePhone(input.data.phone)
  if (!phone) return fieldError('phone', '請輸入有效的電話號碼，例如 0912-345-678 或 02-2345-6789')
  const r = { ...input.data, slotCount: input.data.slotCount ?? 1, phone, lineId: input.data.lineId ?? null, note: input.data.note ?? null }
  const hash = await requestHash(r)
  const existing = await byKey(db, key)
  if (existing) return replay(existing, hash)

  const now = new Date()
  const service = (await loadServices(db)).find((s) => s.id === r.serviceId)
  const checked = await checkCreate(db, service, r.slotId, r.slotCount, now)
  if ('error' in checked) return checked.error
  const run = checked.run
  const first = run[0]
  const last = run.at(-1)!
  const id = crypto.randomUUID()
  const at = now.toISOString()
  const multi = r.slotCount > 1
  const guard = runGuard(run, r.serviceId, at, null)
  const exists = 'EXISTS(SELECT 1 FROM appointments WHERE id=?)'
  for (let attempt = 1; ; attempt += 1) {
    const receipt = {
      reference: reference(now),
      status: 'PENDING',
      serviceName: service!.name,
      ...toSlotClock(new Date(first.starts_at), new Date(last.ends_at)),
      startsAt: first.starts_at,
      endsAt: last.ends_at,
    }
    try {
      const [inserted] = await db.batch([
        db
          .prepare(
            `INSERT INTO appointments(id,reference,service_id,slot_id,end_slot_id,participant_name,phone,line_id,note,status,
            service_code,service_name,snapshot_starts_at,snapshot_ends_at,idempotency_key,request_hash,receipt,created,updated)
            SELECT ?,?,?,?,?,?,?,?,?,'PENDING',?,?,?,?,?,?,?,?,? WHERE ${bookableSql} AND (?=0 OR ${multiSlotSql}) AND ${guard.sql}`,
          )
          .bind(
            id,
            receipt.reference,
            r.serviceId,
            first.id,
            last.id,
            r.participantName,
            r.phone,
            r.lineId,
            r.note,
            service!.code,
            service!.name,
            first.starts_at,
            last.ends_at,
            key,
            hash,
            JSON.stringify(receipt),
            at,
            at,
            r.serviceId,
            Number(multi),
            r.serviceId,
            ...guard.args,
          ),
        db
          .prepare(`INSERT INTO holds(appointment_id,slot_id) SELECT ?,value FROM json_each(?) WHERE ${exists}`)
          .bind(id, JSON.stringify(run.map((s) => s.id)), id),
        db
          .prepare(
            `INSERT INTO appointment_logs(appointment_id,action,to_status,to_slot,to_end_slot,to_service,created)
            SELECT ?,'CREATED','PENDING',?,?,?,? WHERE ${exists}`,
          )
          .bind(id, first.id, last.id, r.serviceId, at, id),
        db
          .prepare(`INSERT INTO changes(actor,action,target,created,details) SELECT ?,'appointment.created',?,?,? WHERE ${exists}`)
          .bind(
            actor.id,
            id,
            at,
            JSON.stringify({
              status: { from: null, to: 'PENDING' },
              slot: { from: null, to: { startsAt: first.starts_at, endsAt: last.ends_at } },
              service: { from: null, to: service!.code },
            }),
            id,
          ),
      ])
      if (inserted.meta.changes) return Response.json({ data: receipt }, { status: 201 })
      // 讀取後狀態有變（服務暫停、時段關閉或被調整）：重新檢查以回報原因
      const again = await checkCreate(db, (await loadServices(db)).find((s) => s.id === r.serviceId), r.slotId, r.slotCount, new Date())
      return 'error' in again ? again.error : slotClosed()
    } catch (e) {
      const message = String(e)
      if (message.includes('SLOT_FULL')) return slotFull(multi ? RUN_MESSAGES.full : undefined)
      if (message.includes('appointments.idempotency_key')) {
        const raced = await byKey(db, key)
        if (raced) return replay(raced, hash)
      }
      // 申請編號撞號時換一個重試（機率極低）
      if (!message.includes('appointments.reference') || attempt >= 3) throw e
    }
  }
}

// ---- 後台查詢 ----

interface AppointmentRow {
  id: string
  reference: string
  service_id: string
  slot_id: string
  end_slot_id: string
  participant_name: string
  phone: string
  line_id: string | null
  note: string | null
  internal_note: string | null
  status: Status
  version: number
  service_code: string
  service_name: string
  snapshot_starts_at: string
  snapshot_ends_at: string
  created: string
  updated: string
  erased_at: string | null
  f_start: string
  f_end: string
  l_start: string
  l_end: string
  held: number
}
const appointmentSql = `SELECT a.*,f.starts_at AS f_start,f.ends_at AS f_end,l.starts_at AS l_start,l.ends_at AS l_end,
  (SELECT COUNT(*) FROM holds WHERE appointment_id=a.id) AS held
  FROM appointments a JOIN slots f ON f.id=a.slot_id JOIN slots l ON l.id=a.end_slot_id`

const slotRef = (id: string, startsAt: string, endsAt: string) => ({
  id,
  ...toSlotClock(new Date(startsAt), new Date(endsAt)),
  startsAt,
  endsAt,
})
const serviceRef = (services: Map<string, Service>, id: string) => ({
  id,
  code: services.get(id)?.code ?? '',
  name: services.get(id)?.name ?? '',
})
// 狀態機：完成只能對已開始的時段操作；終態不能再轉換
function allowed(status: Status, startsAt: string, now: Date): Target[] {
  if (status === 'PENDING') return ['CONFIRMED', 'REJECTED', 'CANCELLED']
  if (status === 'CONFIRMED') return startsAt <= now.toISOString() ? ['COMPLETED', 'CANCELLED'] : ['CANCELLED']
  return []
}
function listItem(a: AppointmentRow, services: Map<string, Service>, now: Date) {
  return {
    id: a.id,
    reference: a.reference,
    participantName: a.participant_name,
    phone: a.phone,
    status: a.status,
    service: serviceRef(services, a.service_id),
    slot: slotRef(a.slot_id, a.f_start, a.f_end),
    endSlot: slotRef(a.end_slot_id, a.l_start, a.l_end),
    slotCount: Math.max(1, a.held),
    serviceNameSnapshot: a.service_name,
    waitingOverdue: !a.erased_at && a.status === 'PENDING' && now.getTime() - Date.parse(a.created) >= OVERDUE_MS,
    erasedAt: a.erased_at,
    version: a.version,
    createdAt: a.created,
    updatedAt: a.updated,
  }
}
function detailOf(a: AppointmentRow, services: Map<string, Service>, now: Date) {
  return {
    ...listItem(a, services, now),
    lineId: a.line_id,
    note: a.note,
    internalNote: a.internal_note,
    snapshot: {
      serviceCode: a.service_code,
      serviceName: a.service_name,
      ...toSlotClock(new Date(a.snapshot_starts_at), new Date(a.snapshot_ends_at)),
      startsAt: a.snapshot_starts_at,
      endsAt: a.snapshot_ends_at,
    },
    // 個資已刪除的預約只供統計，不能再處理
    allowedStatuses: a.erased_at ? [] : allowed(a.status, a.f_start, now),
    canReschedule: !a.erased_at && isActive(a.status),
  }
}
const loadOne = (db: D1Database, id: string) => db.prepare(appointmentSql + ' WHERE a.id=?').bind(id).first<AppointmentRow>()
async function detailResponse(db: D1Database, id: string) {
  const row = await loadOne(db, id)
  return row ? ok(detailOf(row, await serviceMap(db), new Date())) : fail(404, 'NOT_FOUND', NOT_FOUND)
}

const filterSchema = z.object({
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  status: z.enum(STATUSES, { error: '狀態不正確' }).optional(),
  serviceId: uuid('服務識別碼格式不正確').optional(),
  q: z.string().trim().max(50, '關鍵字過長').optional(),
  overdue: z.enum(['true', 'false'], { error: 'overdue 必須是 true 或 false' }).optional(),
  sort: z.enum(['startsAt', 'createdAt', 'updatedAt'], { error: '排序欄位不正確' }).optional(),
  order: z.enum(['asc', 'desc'], { error: '排序方向不正確' }).optional(),
  page: z.string().optional(),
  pageSize: z.string().optional(),
})
type Filters = z.output<typeof filterSchema>
// 列表與匯出共用的篩選及排序
function filterSql(f: Filters, now: Date) {
  const where: string[] = []
  const args: unknown[] = []
  const add = (sql: string, ...values: unknown[]) => {
    where.push(sql)
    args.push(...values)
  }
  if (f.from) add('f.starts_at>=?', taipeiStartOfDay(f.from).toISOString())
  if (f.to) add('f.starts_at<?', taipeiStartOfDay(addDays(f.to, 1)).toISOString())
  if (f.status) add('a.status=?', f.status)
  if (f.serviceId) add('a.service_id=?', f.serviceId)
  if (f.overdue === 'true') add("a.status='PENDING' AND a.erased_at IS NULL AND a.created<=?", new Date(now.getTime() - OVERDUE_MS).toISOString())
  if (f.q) {
    // 姓名、申請編號不分大小寫比對；電話以正規化後的數字比對（至少 3 碼）
    const digits = normalizePhoneDigits(f.q)
    if (digits.length >= 3)
      add('(instr(lower(a.participant_name),lower(?))>0 OR instr(lower(a.reference),lower(?))>0 OR instr(a.phone,?)>0)', f.q, f.q, digits)
    else add('(instr(lower(a.participant_name),lower(?))>0 OR instr(lower(a.reference),lower(?))>0)', f.q, f.q)
  }
  const order = f.order === 'desc' ? 'DESC' : 'ASC'
  const sort =
    f.sort === 'createdAt'
      ? `a.created ${order},a.id`
      : f.sort === 'updatedAt'
        ? `a.updated ${order},a.id`
        : `f.starts_at ${order},a.created,a.id`
  return { where: where.length ? ' WHERE ' + where.join(' AND ') : '', args, sort }
}
function readFilters(q: URLSearchParams) {
  const input = parse(filterSchema, Object.fromEntries(q))
  if ('error' in input) return input
  if (input.data.from && input.data.to && input.data.from > input.data.to)
    return { error: fieldError('to', '結束日期不可早於開始日期') }
  return input
}

async function list(db: D1Database, q: URLSearchParams) {
  const input = readFilters(q)
  if ('error' in input) return input.error
  const now = new Date()
  const { where, args, sort } = filterSql(input.data, now)
  const { page, pageSize } = pagination(q)
  const [count, rows] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT COUNT(*) AS total FROM appointments a JOIN slots f ON f.id=a.slot_id${where}`).bind(...args),
    db.prepare(`${appointmentSql}${where} ORDER BY ${sort} LIMIT ? OFFSET ?`).bind(...args, pageSize, (page - 1) * pageSize),
  ])
  const services = await serviceMap(db)
  return Response.json({
    data: (rows.results as unknown as AppointmentRow[]).map((a) => listItem(a, services, now)),
    meta: { page, pageSize, total: Number(count.results[0].total) },
  })
}

const CSV_HEADER = ['預約編號', '狀態', '服務', '申請時服務', '預約日期', '開始', '結束', '服務對象姓名', '電話', 'LINE ID', '民眾備註', '內部備註', '申請時間', '最後更新']
// 管理員匯出：與列表相同篩選；操作紀錄只記篩選範圍與筆數，不含個資或關鍵字內容
async function exportCsv(db: D1Database, actor: Actor, q: URLSearchParams) {
  if (actor.role !== 'SUPERVISOR') return forbidden()
  const input = readFilters(q)
  if ('error' in input) return input.error
  const f = input.data
  const now = new Date()
  const { where, args, sort } = filterSql(f, now)
  const total = Number(
    await db.prepare(`SELECT COUNT(*) AS total FROM appointments a JOIN slots f ON f.id=a.slot_id${where}`).bind(...args).first('total'),
  )
  if (total > EXPORT_ROW_LIMIT) {
    const message = `符合條件的預約共 ${total} 筆，超過匯出上限 ${EXPORT_ROW_LIMIT} 筆，請縮小日期範圍`
    return fail(400, 'VALIDATION_ERROR', message, { from: [message] })
  }
  const [rows] = await db.batch([
    db.prepare(`${appointmentSql}${where} ORDER BY ${sort} LIMIT ?`).bind(...args, EXPORT_ROW_LIMIT),
    record(db, actor, 'appointment.exported', '', {
      filters: {
        from: f.from ?? null,
        to: f.to ?? null,
        status: f.status ?? null,
        serviceId: f.serviceId ?? null,
        overdue: f.overdue === 'true',
        hasKeyword: !!f.q,
        sort: f.sort ?? 'startsAt',
        order: f.order ?? 'asc',
      },
      count: total,
    }),
  ])
  const services = await serviceMap(db)
  const content = buildCsv(
    CSV_HEADER,
    (rows.results as unknown as AppointmentRow[]).map((a) => {
      const clock = toSlotClock(new Date(a.f_start), new Date(a.l_end))
      return [
        a.reference,
        LABELS[a.status],
        services.get(a.service_id)?.name ?? '',
        a.service_name,
        clock.date,
        clock.startTime,
        clock.endTime,
        a.participant_name,
        a.phone,
        a.line_id,
        a.note,
        a.internal_note,
        formatTaipeiDateTime(new Date(a.created)),
        formatTaipeiDateTime(new Date(a.updated)),
      ]
    }),
  )
  return new Response(content, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="appointments-${taipeiToday(now).replaceAll('-', '')}.csv"`,
    },
  })
}

async function logs(db: D1Database, id: string) {
  const [exists, rows] = await db.batch<Record<string, string | null>>([
    db.prepare('SELECT id FROM appointments WHERE id=?').bind(id),
    db
      .prepare(
        `SELECT g.*,e.name AS actor_name,
        fs.starts_at AS fs_s,fs.ends_at AS fs_e,ts.starts_at AS ts_s,ts.ends_at AS ts_e,
        fe.starts_at AS fe_s,fe.ends_at AS fe_e,te.starts_at AS te_s,te.ends_at AS te_e
        FROM appointment_logs g LEFT JOIN editors e ON e.id=g.actor
        LEFT JOIN slots fs ON fs.id=g.from_slot LEFT JOIN slots ts ON ts.id=g.to_slot
        LEFT JOIN slots fe ON fe.id=g.from_end_slot LEFT JOIN slots te ON te.id=g.to_end_slot
        WHERE g.appointment_id=? ORDER BY g.id`,
      )
      .bind(id),
  ])
  if (!exists.results.length) return fail(404, 'NOT_FOUND', NOT_FOUND)
  const services = await serviceMap(db)
  const ref = (id: string | null, s: string | null, e: string | null) => (id && s && e ? slotRef(id, s, e) : null)
  return ok(
    rows.results.map((g) => ({
      id: String(g.id),
      action: g.action,
      actor: g.actor ? { id: g.actor, displayName: g.actor_name ?? '（已移除的帳號）' } : null,
      fromStatus: g.from_status,
      toStatus: g.to_status,
      fromSlot: ref(g.from_slot, g.fs_s, g.fs_e),
      toSlot: ref(g.to_slot, g.ts_s, g.ts_e),
      fromEndSlot: ref(g.from_end_slot, g.fe_s, g.fe_e) ?? ref(g.from_slot, g.fs_s, g.fs_e),
      toEndSlot: ref(g.to_end_slot, g.te_s, g.te_e) ?? ref(g.to_slot, g.ts_s, g.ts_e),
      fromService: g.from_service ? serviceRef(services, g.from_service) : null,
      toService: g.to_service ? serviceRef(services, g.to_service) : null,
      reason: g.reason,
      createdAt: g.created,
    })),
  )
}

// ---- 後台操作 ----

const statusSchema = z.object({
  expectedVersion: version,
  status: z.enum(TARGETS, { error: '目標狀態不正確' }),
  reason: optionalText(500, '原因').optional(),
})
const rescheduleSchema = z.object({
  expectedVersion: version,
  serviceId: uuid('請選擇服務'),
  slotId: uuid('請選擇時段'),
  slotCount: z
    .int({ error: '時段數必須是整數' })
    .min(1, '至少要預約一個時段')
    .max(SLOT_COUNT_MAX, `一次最多預約 ${SLOT_COUNT_MAX} 個時段`)
    .optional(),
  reason: z
    .string({ error: '請填寫改期原因' })
    .trim()
    .min(1, '請填寫改期原因')
    .refine((s) => [...s].length <= 500, '原因不可超過 500 字'),
})
const eraseSchema = z.object({ expectedVersion: version })
const notesSchema = z.object({ expectedVersion: version, internalNote: optionalText(1000, '內部備註') })

const erasedConflict = () => fail(409, 'INVALID_TRANSITION', '這筆預約的個人資料已刪除，不能再變更')

// 操作紀錄頁的預約項目：只含狀態、時段、服務差異與原因，不含姓名電話
function auditRow(db: D1Database, actor: Actor, action: string, id: string, details: Record<string, unknown>, guard: string, ...args: unknown[]) {
  return db
    .prepare(`INSERT INTO changes(actor,action,target,created,details) SELECT ?,?,?,?,? WHERE ${guard}`)
    .bind(actor.id, action, id, new Date().toISOString(), JSON.stringify(details), ...args)
}

async function updateStatus(request: Request, db: D1Database, actor: Actor, id: string) {
  const input = parse(statusSchema, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  const reason = dto.reason ?? null
  if ((dto.status === 'CANCELLED' || dto.status === 'REJECTED') && !reason) return fieldError('reason', '請填寫原因')
  const current = await loadOne(db, id)
  if (!current) return fail(404, 'NOT_FOUND', NOT_FOUND)
  if (current.version !== dto.expectedVersion) return editConflict()
  if (current.erased_at) return erasedConflict()
  const now = new Date()
  if (!allowed(current.status, current.f_start, now).includes(dto.status)) {
    const message =
      dto.status === 'COMPLETED' && current.status === 'CONFIRMED'
        ? '時段尚未開始，還不能標記完成'
        : `目前狀態「${LABELS[current.status]}」不能變更為「${LABELS[dto.status]}」`
    return fail(409, 'INVALID_TRANSITION', message)
  }
  const at = now.toISOString()
  const [updated] = await db.batch([
    db
      .prepare('UPDATE appointments SET status=?,version=version+1,updated=? WHERE id=? AND version=? AND status=?')
      .bind(dto.status, at, id, current.version, current.status),
    db
      .prepare(
        `INSERT INTO appointment_logs(appointment_id,action,actor,from_status,to_status,reason,created)
        SELECT ?,'STATUS_CHANGED',?,?,?,?,? WHERE changes()=1`,
      )
      .bind(id, actor.id, current.status, dto.status, reason, at),
    auditRow(db, actor, 'appointment.status_changed', id, { status: { from: current.status, to: dto.status }, ...(reason ? { reason } : {}) }, 'changes()=1'),
  ])
  if (!updated.meta.changes) return editConflict()
  return detailResponse(db, id)
}

// 改期：新的安排可以是從 slotId 起連續 slotCount 個時段；目前已占用的時段不受「已關閉／已開始」限制。任何檢查失敗時整筆不變
async function reschedule(request: Request, db: D1Database, actor: Actor, id: string) {
  const input = parse(rescheduleSchema, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  const current = await loadOne(db, id)
  if (!current) return fail(404, 'NOT_FOUND', NOT_FOUND)
  // 未提供時維持目前的時段數，避免只換服務時把多時段預約默默縮成一個時段
  const held = Math.max(1, current.held)
  const count = dto.slotCount ?? held
  const multi = count > 1
  if (current.version !== dto.expectedVersion) return editConflict()
  if (current.erased_at) return erasedConflict()
  if (!isActive(current.status)) return fail(409, 'INVALID_TRANSITION', '只有待確認或已確認的預約可以改期')
  const sameService = dto.serviceId === current.service_id
  if (dto.slotId === current.slot_id && count === held && sameService) return fieldError('slotId', '新的安排與目前相同')
  const services = await loadServices(db)
  const service = services.find((s) => s.id === dto.serviceId)
  if (!service) return fieldError('serviceId', '找不到此服務')
  // 換成其他服務時，該服務必須仍開放預約；維持原服務時允許（下架或暫停的服務，宮方仍可人工處理既有預約）
  if (!sameService && !isBookable(service)) return serviceUnavailable()
  // 多個時段需服務允許連續預約；維持原服務且不比目前長時允許
  const needsMulti = multi && !(sameService && count <= held)
  if (needsMulti && !service.allowMultiSlot) return fieldError('slotCount', '此服務一次只能預約一個時段')

  const run = await loadRun(db, dto.slotId, count, dto.serviceId, id)
  if (!run.length) return fail(404, 'NOT_FOUND', '找不到指定的時段')
  if (run.length < count) return slotClosed('從新時段開始沒有足夠的連續時段，請減少時段數或重新選擇')
  const heldIds = new Set(
    (await db.prepare('SELECT slot_id FROM holds WHERE appointment_id=?').bind(id).all<{ slot_id: string }>()).results.map((h) => h.slot_id),
  )
  const now = new Date()
  const at = now.toISOString()
  for (const slot of run) {
    if (!slot.accepts) return slotClosed('新時段不提供所選服務，請重新選擇')
    if (!heldIds.has(slot.id)) {
      if (!slot.is_open) return slotClosed('新時段已關閉，請重新選擇')
      if (slot.starts_at <= at) return slotClosed('新時段已開始，請重新選擇')
    }
    if (slot.active >= slot.capacity) return slotFull('新時段名額已滿，原預約保持不變')
  }
  const first = run[0]
  const last = run.at(-1)!
  const guard = runGuard(run, dto.serviceId, at, id)
  const serviceGuard = `(?=1 OR ${bookableSql}) AND (?=0 OR ${multiSlotSql})`
  const fromService = services.find((s) => s.id === current.service_id)?.code ?? current.service_code
  try {
    // 每一步都以前一步實際異動的筆數為前提：版本不符時第一步不更新，後面全部跳過
    const [updated] = await db.batch([
      db
        .prepare(
          `UPDATE appointments SET slot_id=?,end_slot_id=?,service_id=?,status='PENDING',version=version+1,updated=?
          WHERE id=? AND version=? AND status IN ${ACTIVE} AND ${serviceGuard} AND ${guard.sql}`,
        )
        .bind(
          first.id,
          last.id,
          dto.serviceId,
          at,
          id,
          current.version,
          Number(sameService),
          dto.serviceId,
          Number(needsMulti),
          dto.serviceId,
          ...guard.args,
        ),
      db.prepare('DELETE FROM holds WHERE appointment_id=? AND changes()=1').bind(id),
      db
        .prepare('INSERT INTO holds(appointment_id,slot_id) SELECT ?,value FROM json_each(?) WHERE changes()=?')
        .bind(id, JSON.stringify(run.map((s) => s.id)), heldIds.size),
      db
        .prepare(
          `INSERT INTO appointment_logs(appointment_id,action,actor,from_status,to_status,from_slot,from_end_slot,
          to_slot,to_end_slot,from_service,to_service,reason,created)
          SELECT ?,'RESCHEDULED',?,?,'PENDING',?,?,?,?,?,?,?,? WHERE changes()=?`,
        )
        .bind(id, actor.id, current.status, current.slot_id, current.end_slot_id, first.id, last.id, current.service_id, dto.serviceId, dto.reason, at, run.length),
      auditRow(
        db,
        actor,
        'appointment.rescheduled',
        id,
        {
          status: { from: current.status, to: 'PENDING' },
          slot: { from: { startsAt: current.f_start, endsAt: current.l_end }, to: { startsAt: first.starts_at, endsAt: last.ends_at } },
          service: { from: fromService, to: service.code },
          reason: dto.reason,
        },
        'changes()=1',
      ),
    ])
    if (!updated.meta.changes) {
      const latest = await loadOne(db, id)
      return latest && latest.version !== current.version ? editConflict() : slotClosed('新時段已有變動，請重新選擇')
    }
  } catch (e) {
    if (String(e).includes('SLOT_FULL')) return slotFull('新時段名額已滿，原預約保持不變')
    throw e
  }
  return detailResponse(db, id)
}

// 內部備註不影響名額；紀錄不保存備註內容
async function updateNotes(request: Request, db: D1Database, actor: Actor, id: string) {
  const input = parse(notesSchema, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  const current = await loadOne(db, id)
  if (!current) return fail(404, 'NOT_FOUND', NOT_FOUND)
  if (current.version !== dto.expectedVersion) return editConflict()
  if (current.erased_at) return erasedConflict()
  if (current.internal_note === dto.internalNote) return detailResponse(db, id)
  const at = new Date().toISOString()
  const statements: D1PreparedStatement[] = [
    db
      .prepare('UPDATE appointments SET internal_note=?,version=version+1,updated=? WHERE id=? AND version=?')
      .bind(dto.internalNote, at, id, current.version),
    db
      .prepare("INSERT INTO appointment_logs(appointment_id,action,actor,created) SELECT ?,'NOTE_UPDATED',?,? WHERE changes()=1")
      .bind(id, actor.id, at),
    auditRow(db, actor, 'appointment.note_updated', id, {}, 'changes()=1'),
  ]
  const [updated] = await db.batch(statements)
  if (!updated.meta.changes) return editConflict()
  return detailResponse(db, id)
}

// ---- 個資清除 ----

// 清除可識別個人的內容，只留服務、時間與狀態供統計。
// 符合 where 的預約一次處理完（固定 5 個 statement），後面各步以這次的 erased_at 辨識剛清除的預約
function eraseStatements(db: D1Database, actorId: string | null, at: string, where: string, ...args: unknown[]) {
  const erased = '(SELECT id FROM appointments WHERE erased_at=?)'
  return [
    db
      .prepare(
        `UPDATE appointments SET participant_name=?,phone='',line_id=NULL,note=NULL,internal_note=NULL,request_hash=?,
        erased_at=?,version=version+1,updated=? WHERE erased_at IS NULL AND ${where}`,
      )
      .bind(ERASED_NAME, ERASED_HASH, at, at, ...args),
    db
      .prepare(
        `INSERT INTO appointment_logs(appointment_id,action,actor,created) SELECT id,'DATA_ERASED',?,? FROM appointments a
        WHERE erased_at=? AND NOT EXISTS(SELECT 1 FROM appointment_logs WHERE appointment_id=a.id AND action='DATA_ERASED')`,
      )
      .bind(actorId, at, at),
    db
      .prepare(
        `INSERT INTO changes(actor,action,target,created) SELECT ?,'appointment.data_erased',id,? FROM appointments a
        WHERE erased_at=? AND NOT EXISTS(SELECT 1 FROM changes WHERE target=a.id AND action='appointment.data_erased')`,
      )
      .bind(actorId ?? 'system', at, at),
    // 取消、改期原因是自由填寫的文字，可能提到個人情況
    db.prepare(`UPDATE appointment_logs SET reason=NULL WHERE reason IS NOT NULL AND appointment_id IN ${erased}`).bind(at),
    db
      .prepare(
        `UPDATE changes SET details=json_remove(details,'$.reason')
        WHERE details IS NOT NULL AND action GLOB 'appointment.*' AND target IN ${erased}`,
      )
      .bind(at),
  ]
}

// 應民眾要求提前刪除；進行中的預約要先取消或完成，避免刪掉後無法聯繫
async function erase(request: Request, db: D1Database, actor: Actor, id: string) {
  if (actor.role !== 'SUPERVISOR') return forbidden()
  const input = parse(eraseSchema, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  const current = await loadOne(db, id)
  if (!current) return fail(404, 'NOT_FOUND', NOT_FOUND)
  if (current.version !== dto.expectedVersion) return editConflict()
  if (current.erased_at) return erasedConflict()
  if (isActive(current.status)) return fail(409, 'INVALID_TRANSITION', '請先取消、不受理或完成這筆預約，再刪除個人資料')
  const at = new Date().toISOString()
  const [updated] = await db.batch(eraseStatements(db, actor.id, at, `id=? AND version=? AND status NOT IN ${ACTIVE}`, id, current.version))
  if (!updated.meta.changes) return editConflict()
  return detailResponse(db, id)
}

// 每天由 Cron Trigger 執行：清除保存滿三年的預約（不論狀態），回傳筆數
export async function eraseExpiredAppointments(db: D1Database, now = new Date()) {
  const [updated] = await db.batch(
    eraseStatements(db, null, now.toISOString(), 'end_slot_id IN (SELECT id FROM slots WHERE ends_at<?)', retentionCutoff(now).toISOString()),
  )
  return updated.meta.changes
}

export async function adminAppointments(request: Request, db: D1Database, actor: Actor, parts: string[], q: URLSearchParams) {
  const [id, action] = parts
  if (parts.length > 2) return notFound()
  const method = request.method
  if (!id) return method === 'GET' ? list(db, q) : notFound()
  if (id === 'export.csv') return method === 'GET' && !action ? exportCsv(db, actor, q) : notFound()
  if (!isUuid(id)) return fail(404, 'NOT_FOUND', NOT_FOUND)
  const key = id.toLowerCase()
  if (method === 'GET') return !action ? detailResponse(db, key) : action === 'logs' ? logs(db, key) : notFound()
  if (method !== 'PATCH') return notFound()
  if (action === 'status') return updateStatus(request, db, actor, key)
  if (action === 'reschedule') return reschedule(request, db, actor, key)
  if (action === 'erase') return erase(request, db, actor, key)
  if (action === 'notes') return updateNotes(request, db, actor, key)
  return notFound()
}
