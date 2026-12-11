import { Prisma } from '../../generated/prisma/client'
import type { AppointmentStatus } from '../../generated/prisma/enums'
import { addDays, taipeiToday, toTaipeiDateString, type DateString } from '../../common/time/taipei-time'
import type { PrismaService } from '../../database/prisma.service'
import type { TransactionClient } from '../../database/transactions'

// 預約領域共用規則：占用狀態、預約窗口、服務可預約判斷、連續時段與 FOR SHARE 鎖。
// 名額以 appointment_slot_holds 計算：一筆預約占一個或多個連續時段，每個時段各算一位。
// 鎖定順序（全系統共用）：content_entries → booking_services → appointment_slots（依 id）→ appointments → media_assets

export type DbClient = PrismaService | TransactionClient

// 占用名額的狀態
export const ACTIVE_APPOINTMENT_STATUSES = ['PENDING', 'CONFIRMED'] as const satisfies readonly AppointmentStatus[]

export function isActiveStatus(status: AppointmentStatus): boolean {
  return ACTIVE_APPOINTMENT_STATUSES.some((active) => active === status)
}

// ---- 預約窗口 ----

export const DEFAULT_BOOKING_WINDOW = { startOffsetDays: 1, days: 30 } as const
const START_OFFSET_RANGE = { min: 0, max: 14 } as const
const DAYS_RANGE = { min: 1, max: 180 } as const

export interface BookingWindow {
  startOffsetDays: number
  days: number
  // 台北日期，含頭含尾
  from: DateString
  to: DateString
}

// 由設定值與現在時間計算窗口；設定缺漏或超出範圍時使用預設
export function computeBookingWindow(settings: unknown, now: Date): BookingWindow {
  const startOffsetDays = readIntInRange(settings, 'startOffsetDays', START_OFFSET_RANGE) ?? DEFAULT_BOOKING_WINDOW.startOffsetDays
  const days = readIntInRange(settings, 'days', DAYS_RANGE) ?? DEFAULT_BOOKING_WINDOW.days
  const today = taipeiToday(now)
  const from = addDays(today, startOffsetDays)
  return { startOffsetDays, days, from, to: addDays(from, days - 1) }
}

// 讀已發布 SITE_SETTINGS 版本的 bookingWindow；沒有已發布設定就用預設
export async function readBookingWindow(client: DbClient, now: Date): Promise<BookingWindow> {
  const entry = await client.contentEntry.findFirst({
    where: { kind: 'SITE_SETTINGS', archivedAt: null, publishedRevisionId: { not: null } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { publishedRevision: { select: { payload: true } } },
  })
  const payload: unknown = entry?.publishedRevision?.payload
  const settings = isRecord(payload) ? payload.bookingWindow : undefined
  return computeBookingWindow(settings, now)
}

// 時段是否可供民眾申請：台北日期在窗口內，且尚未開始
export function isWithinBookingWindow(startsAt: Date, window: BookingWindow, now: Date): boolean {
  const date = toTaipeiDateString(startsAt)
  return date >= window.from && date <= window.to && startsAt.getTime() > now.getTime()
}

// ---- 服務 ----

export type BookingServicePublicStatus = 'PUBLISHED' | 'UNPUBLISHED' | 'ARCHIVED'

export interface BookingServiceSummary {
  id: string
  code: string
  contentEntryId: string
  slug: string | null
  // 目前名稱：已發布版本優先，否則草稿；都沒有時用 code
  name: string
  publicStatus: BookingServicePublicStatus
  bookingEnabled: boolean
  specialDateOnly: boolean
  allowMultiSlot: boolean
  version: number
  updatedAt: Date
}

interface ServiceSummaryRow {
  id: string
  code: string
  content_entry_id: string
  slug: string | null
  published_name: string | null
  draft_name: string | null
  has_published: boolean
  archived: boolean
  booking_enabled: boolean
  special_date_only: boolean
  allow_multi_slot: boolean
  version: number
  updated_at: Date
}

// 以 SQL 只取 payload 的 name，避免把整份長文 payload 讀進來
export async function loadServiceSummaries(client: DbClient, ids?: readonly string[]): Promise<BookingServiceSummary[]> {
  const filter =
    ids === undefined ? Prisma.empty : Prisma.sql`WHERE bs."id" = ANY(${[...ids]}::uuid[])`
  const rows = await client.$queryRaw<ServiceSummaryRow[]>(Prisma.sql`
    SELECT bs."id"::text AS "id", bs."code", bs."content_entry_id"::text AS "content_entry_id", ce."slug",
      pr."payload"->>'name' AS "published_name", ce."draft_payload"->>'name' AS "draft_name",
      (ce."published_revision_id" IS NOT NULL) AS "has_published", (ce."archived_at" IS NOT NULL) AS "archived",
      bs."booking_enabled", bs."special_date_only", bs."allow_multi_slot", bs."version", bs."updated_at"
    FROM "booking_services" bs
    JOIN "content_entries" ce ON ce."id" = bs."content_entry_id"
    LEFT JOIN "content_revisions" pr ON pr."id" = ce."published_revision_id"
    ${filter}
    ORDER BY bs."code" ASC, bs."id" ASC
  `)
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    contentEntryId: row.content_entry_id,
    slug: row.slug,
    name: nonEmpty(row.published_name) ?? nonEmpty(row.draft_name) ?? row.code,
    publicStatus: row.archived ? 'ARCHIVED' : row.has_published ? 'PUBLISHED' : 'UNPUBLISHED',
    bookingEnabled: row.booking_enabled,
    specialDateOnly: row.special_date_only,
    allowMultiSlot: row.allow_multi_slot,
    version: row.version,
    updatedAt: row.updated_at,
  }))
}

export async function loadServiceSummary(client: DbClient, id: string): Promise<BookingServiceSummary | undefined> {
  const [summary] = await loadServiceSummaries(client, [id])
  return summary
}

// 民眾可申請：內容已發布且未封存、預約開關開啟（仍需有接受該服務的時段）
export function isServiceBookable(service: Pick<BookingServiceSummary, 'publicStatus' | 'bookingEnabled'>): boolean {
  return service.publicStatus === 'PUBLISHED' && service.bookingEnabled
}

// ---- 鎖 ----

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// 建立／改期預約時以 FOR SHARE 鎖服務列：允許多筆申請並行，但與下架／暫停（FOR UPDATE）互斥。
// 回傳實際鎖到的 id（已排序）
export async function lockBookingServicesForShare(tx: TransactionClient, ids: readonly string[]): Promise<string[]> {
  const sortedIds = [...new Set(ids.map((id) => id.toLowerCase()))].sort()
  if (sortedIds.length === 0) return []
  const invalid = sortedIds.find((id) => !UUID_PATTERN.test(id))
  if (invalid !== undefined) throw new Error(`鎖定的 id 不是 UUID：${invalid}`)
  const rows = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT "id"::text AS "id" FROM "booking_services" WHERE "id" = ANY(${sortedIds}::uuid[]) ORDER BY "id" FOR SHARE`,
  )
  return rows.map((row) => row.id)
}

// ---- 名額 ----

// 計算占用此時段的有效預約數（含從較早時段連續占用到此時段的預約）；呼叫前應已鎖定該時段
export async function countActiveAppointments(client: DbClient, slotId: string, excludeAppointmentId?: string): Promise<number> {
  return client.appointmentSlotHold.count({
    where: {
      slotId,
      appointment: { status: { in: [...ACTIVE_APPOINTMENT_STATUSES] } },
      ...(excludeAppointmentId === undefined ? {} : { appointmentId: { not: excludeAppointmentId } }),
    },
  })
}

// 多個時段各自被占用的有效預約數
export async function countActiveBySlot(client: DbClient, slotIds: readonly string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>()
  if (slotIds.length === 0) return result
  const groups = await client.appointmentSlotHold.groupBy({
    by: ['slotId'],
    where: { slotId: { in: [...slotIds] }, appointment: { status: { in: [...ACTIVE_APPOINTMENT_STATUSES] } } },
    _count: { _all: true },
  })
  for (const group of groups) result.set(group.slotId, group._count._all)
  return result
}

// ---- 連續時段 ----

export interface RunSlot {
  id: string
  startsAt: Date
  endsAt: Date
  capacity: number
  isOpen: boolean
  // 是否接受指定的服務
  acceptsService: boolean
}

// 從第一個時段起，依時間順序取 count 個時段的 id（時段全域不重疊，因此連續的時段必定是時間上緊接的下一個）。
// 不鎖定、不驗證是否相接，只用來決定要鎖哪些列；鎖定後要再以 loadSlotRun 讀取並驗證。第一個時段不存在時回空陣列
export async function findSlotRunIds(client: DbClient, firstSlotId: string, count: number): Promise<string[]> {
  const first = await client.appointmentSlot.findUnique({ where: { id: firstSlotId }, select: { id: true, startsAt: true } })
  if (first === null) return []
  if (count <= 1) return [first.id]
  const slots = await client.appointmentSlot.findMany({
    where: { startsAt: { gte: first.startsAt } },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    take: count,
    select: { id: true },
  })
  return slots.map((slot) => slot.id)
}

// 讀取（已鎖定的）時段，依時間排序後回傳從第一個時段起「前後相接」且與第一個時段同一個台北日期的部分；
// 第一個時段不存在時回空陣列。回傳長度小於要求的數量，表示後面沒有足夠的連續時段（中間有空檔、跨日、時段不存在或期間有變動）
export async function loadSlotRun(client: DbClient, ids: readonly string[], firstSlotId: string, serviceId: string): Promise<RunSlot[]> {
  if (ids.length === 0) return []
  const rows = await client.appointmentSlot.findMany({
    where: { id: { in: [...ids] } },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      capacity: true,
      isOpen: true,
      slotServices: { where: { serviceId }, select: { serviceId: true } },
    },
  })
  const run: RunSlot[] = []
  for (const row of rows) {
    const previous = run.at(-1)
    if (previous === undefined ? row.id !== firstSlotId : row.startsAt.getTime() !== previous.endsAt.getTime()) break
    // 不跨過台北的午夜：一筆預約的時間都在同一天
    if (run[0] !== undefined && toTaipeiDateString(row.startsAt) !== toTaipeiDateString(run[0].startsAt)) break
    run.push({
      id: row.id,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      capacity: row.capacity,
      isOpen: row.isOpen,
      acceptsService: row.slotServices.length > 0,
    })
  }
  return run
}

// ---- 小工具 ----

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readIntInRange(source: unknown, key: string, range: { min: number; max: number }): number | undefined {
  if (!isRecord(source)) return undefined
  const value = source[key]
  if (typeof value !== 'number' || !Number.isInteger(value)) return undefined
  if (value < range.min || value > range.max) return undefined
  return value
}

function nonEmpty(value: string | null): string | undefined {
  if (value === null) return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}
