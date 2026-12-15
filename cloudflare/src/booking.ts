import type { D1Database } from '@cloudflare/workers-types'
import { z } from 'zod'
import { addDays, isDateString, taipeiToday, toTaipeiDateString } from '../../apps/api/src/common/time/taipei-time'
import { type Actor, credit, notFound, ok } from './common'

// 預約領域共用規則。對應原站 apps/api/src/modules/booking-services/booking-rules.ts，
// 但以 D1 batch（單一交易）＋條件寫入＋觸發器取代 PostgreSQL 的列鎖。

export const ACTIVE = "('PENDING','CONFIRMED')"
export const STATUSES = ['PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'REJECTED'] as const
export type Status = (typeof STATUSES)[number]
export const isActive = (status: string) => status === 'PENDING' || status === 'CONFIRMED'

// ---- 錯誤回應（與原站相同的 { error: { code, message, fieldErrors } }） ----

type FieldErrors = Record<string, string[]>
export function fail(status: number, code: string, message: string, fieldErrors?: FieldErrors) {
  return Response.json({ error: { code, message, ...(fieldErrors ? { fieldErrors } : {}) } }, { status })
}
export const fieldError = (field: string, message: string) => fail(400, 'VALIDATION_ERROR', message, { [field]: [message] })
export const editConflict = () => fail(409, 'EDIT_CONFLICT', '資料已被其他人更新，請重新載入後再編輯')
export const slotClosed = (message = '此時段已不開放申請，請重新選擇') => fail(409, 'SLOT_CLOSED', message)
export const slotFull = (message = '此時段名額已滿，請重新選擇') => fail(409, 'SLOT_FULL', message)
export const serviceUnavailable = () => fail(409, 'SERVICE_UNAVAILABLE', '此服務目前不開放預約')

// 驗證失敗時把 zod 的問題整理成 fieldErrors，畫面可以標在對應欄位
export function parse<T extends z.ZodType>(schema: T, value: unknown): { data: z.output<T> } | { error: Response } {
  const result = schema.safeParse(value)
  if (result.success) return { data: result.data }
  const fieldErrors: FieldErrors = {}
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? '_')
    ;(fieldErrors[key] ??= []).push(issue.message)
  }
  const first = Object.values(fieldErrors)[0]?.[0] ?? '輸入資料有誤，請檢查欄位'
  return { error: fail(400, 'VALIDATION_ERROR', first, fieldErrors) }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)
export const uuid = (message: string) => z.string({ error: message }).regex(UUID, message).transform((s) => s.toLowerCase())
export const calendarDate = z.string({ error: '日期格式必須是 YYYY-MM-DD' }).refine(isDateString, '日期格式必須是 YYYY-MM-DD')
export const clockTime = z.string({ error: '時間格式必須是 HH:mm' }).regex(/^([01]\d|2[0-3]):[0-5]\d$/, '時間格式必須是 HH:mm')
export const version = z.int({ error: '版本必須是整數' }).min(1, '版本必須是正整數')
// 選填文字：去除前後空白，空字串視為 null；長度以字元計算
export function optionalText(max: number, label: string) {
  return z
    .string({ error: `${label}必須是文字` })
    .nullable()
    .transform((s) => (s === null ? null : s.trim().normalize('NFC') || null))
    .refine((s) => s === null || [...s].length <= max, `${label}不可超過 ${max} 字`)
}

// ---- 預約窗口（台北日期，含頭含尾） ----

export interface BookingWindow {
  from: string
  to: string
}
function inRange(value: unknown, min: number, max: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined
}
export function computeWindow(settings: unknown, now: Date): BookingWindow {
  const s = settings && typeof settings === 'object' ? (settings as Record<string, unknown>) : {}
  const offset = inRange(s.startOffsetDays, 0, 14) ?? 1
  const days = inRange(s.days, 1, 180) ?? 30
  const from = addDays(taipeiToday(now), offset)
  return { from, to: addDays(from, days - 1) }
}
// 讀已發布的網站設定；沒有已發布設定時用預設（明天起 30 天）
export async function bookingWindow(db: D1Database, now: Date) {
  const row = await db
    .prepare(
      `SELECT json_extract(r.payload,'$.bookingWindow') AS w FROM entries e JOIN revisions r ON r.id=e.published_id
      WHERE e.kind='SITE_SETTINGS' AND e.archived IS NULL`,
    )
    .first<{ w: string | null }>()
  return computeWindow(row?.w ? JSON.parse(row.w) : undefined, now)
}
export function inWindow(startsAt: string, window: BookingWindow, now: Date) {
  const date = toTaipeiDateString(new Date(startsAt))
  return date >= window.from && date <= window.to && startsAt > now.toISOString()
}

// ---- 服務（內容在 entries，預約設定在 entries.booking） ----

export interface Service {
  id: string
  code: string
  contentEntryId: string
  slug: string | null
  name: string
  publicStatus: 'PUBLISHED' | 'UNPUBLISHED' | 'ARCHIVED'
  bookingEnabled: boolean
  specialDateOnly: boolean
  allowMultiSlot: boolean
  version: number
  updatedAt: string
  updatedBy: { id: string; displayName: string } | null
}
interface ServiceRow {
  id: string
  slug: string | null
  draft: string
  published: string | null
  archived: string | null
  booking: string
  created: string
}
export const serviceSql = `SELECT e.id,e.slug,e.draft,r.payload AS published,e.archived,e.booking,e.created
  FROM entries e LEFT JOIN revisions r ON r.id=e.published_id WHERE e.kind='SERVICE' AND e.booking IS NOT NULL`
const nonEmpty = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
export function toService(row: ServiceRow): Service {
  const b = JSON.parse(row.booking)
  const published = row.published ? JSON.parse(row.published) : null
  return {
    id: b.serviceId,
    code: b.code,
    contentEntryId: row.id,
    slug: row.slug,
    name: nonEmpty(published?.name) ?? nonEmpty(JSON.parse(row.draft).name) ?? b.code,
    publicStatus: row.archived ? 'ARCHIVED' : published ? 'PUBLISHED' : 'UNPUBLISHED',
    bookingEnabled: !!b.bookingEnabled,
    specialDateOnly: !!b.specialDateOnly,
    allowMultiSlot: !!b.allowMultiSlot,
    version: b.version ?? 1,
    updatedAt: b.updatedAt ?? row.created,
    updatedBy: b.updatedBy ?? null,
  }
}
export const byCode = (a: Service, b: Service) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.id.localeCompare(b.id))
export async function loadServices(db: D1Database) {
  const rows = (await db.prepare(serviceSql).all<ServiceRow>()).results
  return rows.map(toService).sort(byCode)
}
export async function serviceMap(db: D1Database) {
  return new Map((await loadServices(db)).map((s) => [s.id, s]))
}
export const isBookable = (s: Service) => s.publicStatus === 'PUBLISHED' && s.bookingEnabled
// 寫入時再次確認服務仍可申請（同一交易內），避免讀取後服務被下架或暫停
export const bookableSql = `EXISTS(SELECT 1 FROM entries WHERE kind='SERVICE' AND json_extract(booking,'$.serviceId')=?
  AND json_extract(booking,'$.bookingEnabled')=1 AND published_id IS NOT NULL AND archived IS NULL)`
export const multiSlotSql = `EXISTS(SELECT 1 FROM entries WHERE kind='SERVICE' AND json_extract(booking,'$.serviceId')=?
  AND json_extract(booking,'$.allowMultiSlot')=1)`

// 此服務尚未結束的有效預約數（連續多個時段時以最後一個時段的結束判斷）
export const futureActiveSql = `SELECT COUNT(*) AS n FROM appointments a JOIN slots s ON s.id=a.end_slot_id
  WHERE a.service_id=? AND s.ends_at>? AND a.status IN ${ACTIVE}`

// 不需要「changes()=1」前提的操作紀錄（匯出、複製等）
export function record(db: D1Database, actor: Actor, action: string, target: string, details: Record<string, unknown>) {
  return db
    .prepare('INSERT INTO changes(actor,action,target,created,details) VALUES(?,?,?,?,?)')
    .bind(actor.id, action, target, new Date().toISOString(), JSON.stringify(details))
}

// ---- 服務預約設定 /admin/booking-services ----

async function serviceDtos(db: D1Database, only?: string) {
  const now = new Date().toISOString()
  const [rows, slots, appointments] = await db.batch<Record<string, unknown>>([
    db.prepare(serviceSql),
    db.prepare(`SELECT ss.service_id AS id,COUNT(*) AS total,SUM(s.is_open) AS open FROM slot_services ss
      JOIN slots s ON s.id=ss.slot_id WHERE s.starts_at>? GROUP BY ss.service_id`).bind(now),
    db.prepare(`SELECT a.service_id AS id,COUNT(*) AS n FROM appointments a JOIN slots s ON s.id=a.end_slot_id
      WHERE s.ends_at>? AND a.status IN ${ACTIVE} GROUP BY a.service_id`).bind(now),
  ])
  const slotStats = new Map(slots.results.map((r) => [r.id, r]))
  const active = new Map(appointments.results.map((r) => [r.id, Number(r.n)]))
  return (rows.results as unknown as ServiceRow[])
    .map(toService)
    .filter((s) => !only || s.id === only)
    .sort(byCode)
    .map((s) => ({
      id: s.id,
      code: s.code,
      contentEntryId: s.contentEntryId,
      name: s.name,
      slug: s.slug,
      publicStatus: s.publicStatus,
      bookingEnabled: s.bookingEnabled,
      specialDateOnly: s.specialDateOnly,
      allowMultiSlot: s.allowMultiSlot,
      bookable: isBookable(s),
      futureSlotCount: Number(slotStats.get(s.id)?.total ?? 0),
      futureOpenSlotCount: Number(slotStats.get(s.id)?.open ?? 0),
      futureActiveAppointmentCount: active.get(s.id) ?? 0,
      version: s.version,
      updatedAt: s.updatedAt,
      updatedBy: s.updatedBy,
    }))
}

const serviceUpdate = z.strictObject({
  expectedVersion: version,
  bookingEnabled: z.boolean({ error: '預約開關必須是 true 或 false' }).optional(),
  specialDateOnly: z.boolean({ error: '特殊日期設定必須是 true 或 false' }).optional(),
  allowMultiSlot: z.boolean({ error: '連續預約設定必須是 true 或 false' }).optional(),
})
const FLAGS = ['bookingEnabled', 'specialDateOnly', 'allowMultiSlot'] as const

export async function bookingServices(request: Request, db: D1Database, actor: Actor, parts: string[]) {
  const [id] = parts
  if (parts.length > 1) return notFound()
  if (request.method === 'GET') {
    if (!id) return ok(await serviceDtos(db))
    if (!isUuid(id)) return fail(404, 'NOT_FOUND', '找不到此預約服務')
    const [dto] = await serviceDtos(db, id.toLowerCase())
    return dto ? ok(dto) : fail(404, 'NOT_FOUND', '找不到此預約服務')
  }
  if (request.method !== 'PATCH' || !id) return notFound()
  if (!isUuid(id)) return fail(404, 'NOT_FOUND', '找不到此預約服務')
  const input = parse(serviceUpdate, await request.json())
  if ('error' in input) return input.error
  const dto = input.data
  if (FLAGS.every((flag) => dto[flag] === undefined)) return fieldError('bookingEnabled', '請至少修改一個設定')
  const current = (await loadServices(db)).find((s) => s.id === id.toLowerCase())
  if (!current) return fail(404, 'NOT_FOUND', '找不到此預約服務')
  if (current.version !== dto.expectedVersion) return editConflict()
  const changes: Record<string, { from: boolean; to: boolean }> = {}
  for (const flag of FLAGS) {
    const next = dto[flag]
    if (next !== undefined && next !== current[flag]) changes[flag] = { from: current[flag], to: next }
  }
  // 值沒有變化時不遞增版本、不寫紀錄。關閉預約只影響之後的新申請，既有預約保留。
  if (!Object.keys(changes).length) return ok((await serviceDtos(db, current.id))[0])
  const next = Object.fromEntries(FLAGS.map((flag) => [flag, dto[flag] ?? current[flag]]))
  const [updated] = await db.batch([
    db
      .prepare(
        `UPDATE entries SET booking=json_set(booking,'$.bookingEnabled',json(?),'$.specialDateOnly',json(?),
        '$.allowMultiSlot',json(?),'$.version',?,'$.updatedAt',?,'$.updatedBy',json(?))
        WHERE kind='SERVICE' AND json_extract(booking,'$.serviceId')=? AND COALESCE(json_extract(booking,'$.version'),1)=?`,
      )
      .bind(
        String(next.bookingEnabled),
        String(next.specialDateOnly),
        String(next.allowMultiSlot),
        current.version + 1,
        new Date().toISOString(),
        JSON.stringify(credit(actor)),
        current.id,
        current.version,
      ),
    db
      .prepare('INSERT INTO changes(actor,action,target,created,details) SELECT ?,?,?,?,? WHERE changes()=1')
      .bind(actor.id, 'booking_service.updated', current.id, new Date().toISOString(), JSON.stringify(changes)),
  ])
  if (!updated.meta.changes) return editConflict()
  return ok((await serviceDtos(db, current.id))[0])
}
