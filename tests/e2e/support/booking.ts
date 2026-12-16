import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { expect, type APIRequestContext, type APIResponse, type Locator, type Page } from '@playwright/test'
import { endpoint, expectOk, getJson, isRecord, readJson, readPath } from './api.ts'
import { sendMutation } from './auth.ts'
import type { E2EDatabase } from './db.ts'

/*
 * 預約相關的測試資料與公開預約畫面操作。
 * - 服務：使用 db:seed 建立的六個服務（已發布），測試只把「線上預約」打開，不建立新服務。
 * - 時段：所有時段共用接待資源，DB 以 EXCLUDE 禁止重疊；createSlot 隨機挑選公開窗口內的空檔，
 *   撞到其他測試的時段就換一個時間重試，因此平行執行不會互相干擾。
 * - 公開預約畫面的選擇器以 apps/web/src/components/appointment/* 的可存取名稱為準。
 */

/** db:seed 建立、不限特定日期的服務（補運祭改） */
export const DEFAULT_BOOKING_SERVICE_SLUG = 'buyun-jigai'

export interface BookableServiceInfo {
  /** booking_services.id，公開 API 的 booking.serviceId */
  serviceId: string
  slug: string
  name: string
}

/**
 * 打開指定服務的線上預約（直接改 DB，與內容草稿無關），再從公開 API 讀回服務名稱與 serviceId。
 * 多個測試同時呼叫結果相同；不會改動其他欄位。
 */
export async function enableOnlineBooking(
  db: E2EDatabase,
  request: APIRequestContext,
  slug: string = DEFAULT_BOOKING_SERVICE_SLUG,
): Promise<BookableServiceInfo> {
  const exists = await db.count(
    `select count(*)::int as count
     from booking_services bs join content_entries ce on ce.id = bs.content_entry_id
     where ce.kind = 'SERVICE' and ce.slug = $1`,
    [slug],
  )
  if (exists !== 1) throw new Error(`找不到服務 ${slug} 的預約設定（booking_services）；請確認 db:seed 已建立六個服務`)
  await db.query(
    `update booking_services set booking_enabled = true, version = version + 1, updated_at = now()
     where booking_enabled = false
       and content_entry_id = (select id from content_entries where kind = 'SERVICE' and slug = $1)`,
    [slug],
  )

  const { status, body } = await getJson(request, endpoint('GET', ['/api/v1/public/services']))
  if (status !== 200) throw new Error(`GET /public/services 回應 ${status}：${JSON.stringify(body)}`)
  const items = readPath(body, 'data')
  const item = Array.isArray(items) ? items.find((entry) => isRecord(entry) && entry.slug === slug) : undefined
  const serviceId = readPath(item, 'booking.serviceId')
  const name = readPath(item, 'name')
  if (typeof serviceId !== 'string' || typeof name !== 'string' || readPath(item, 'booking.enabled') !== true) {
    throw new Error(`公開服務清單中 ${slug} 不可預約：${JSON.stringify(item)}`)
  }
  return { serviceId, slug, name }
}

/** db:seed 建立的「命盤論事」：連續預約多個時段的測試專用，避免影響使用預設服務的 spec */
export const MULTI_SLOT_SERVICE_SLUG = 'mingpan'

/**
 * 打開指定服務的線上預約與「可連續預約多個時段」（直接改 DB），回傳服務資訊。
 * 多個測試同時呼叫結果相同；只在需要時更新，不改動其他欄位。
 */
export async function enableMultiSlotBooking(
  db: E2EDatabase,
  request: APIRequestContext,
  slug: string = MULTI_SLOT_SERVICE_SLUG,
): Promise<BookableServiceInfo> {
  await db.query(
    `update booking_services set booking_enabled = true, allow_multi_slot = true, version = version + 1, updated_at = now()
     where (booking_enabled = false or allow_multi_slot = false)
       and content_entry_id = (select id from content_entries where kind = 'SERVICE' and slug = $1)`,
    [slug],
  )
  const service = await enableOnlineBooking(db, request, slug)
  const { body } = await getJson(request, endpoint('GET', ['/api/v1/public/services']))
  const items = readPath(body, 'data')
  const item = Array.isArray(items) ? items.find((entry) => isRecord(entry) && entry.slug === slug) : undefined
  if (readPath(item, 'booking.allowMultiSlot') !== true) {
    throw new Error(`公開服務清單中 ${slug} 沒有開啟連續預約多個時段：${JSON.stringify(item)}`)
  }
  return service
}

// ── 時段 ──────────────────────────────────────────────────

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000

export interface TestSlot {
  id: string
  startsAt: Date
  endsAt: Date
  capacity: number
  /** 台北曆日 YYYY-MM-DD */
  date: string
  /** 台北時間 HH:mm */
  start: string
  end: string
}

export interface CreateSlotOptions {
  serviceIds: readonly string[]
  /** 預設 1 */
  capacity?: number
  /** 指定台北曆日；未給時在今天＋3～24 天內隨機（預設公開窗口為明天起 30 天） */
  date?: string
  /** 預設 true */
  isOpen?: boolean
  /** 預設 15 分鐘 */
  durationMinutes?: number
  /** 指定台北開始時間 HH:mm（需同時給 date）；撞到既有時段時直接失敗，不換時間 */
  startTime?: string
  /** 內部說明 */
  internalNote?: string
}

/** 台北今天＋offsetDays 的曆日 */
export function taipeiDate(offsetDays: number, now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + TAIPEI_OFFSET_MS + offsetDays * 24 * 60 * MINUTE_MS)
  return shifted.toISOString().slice(0, 10)
}

function taipeiInstant(date: string, minuteOfDay: number): Date {
  const [year, month, day] = date.split('-').map(Number)
  if (year === undefined || month === undefined || day === undefined) throw new Error(`日期格式錯誤：${date}`)
  return new Date(Date.UTC(year, month - 1, day, 0, minuteOfDay) - TAIPEI_OFFSET_MS)
}

function taipeiClock(instant: Date): { date: string; time: string } {
  const iso = new Date(instant.getTime() + TAIPEI_OFFSET_MS).toISOString()
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) }
}

function clockMinutes(clock: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(clock)
  if (!match) throw new Error(`時間格式必須是 HH:mm：${clock}`)
  return Number(match[1]) * 60 + Number(match[2])
}

function isExclusionViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === '23P01'
}

/** 建立時段並指定接受的服務；與既有時段重疊時換時間重試 */
export async function createSlot(db: E2EDatabase, options: CreateSlotOptions): Promise<TestSlot> {
  const capacity = options.capacity ?? 1
  const duration = options.durationMinutes ?? 15
  const fixed = options.startTime
  if (fixed !== undefined && options.date === undefined) throw new Error('指定 startTime 時也要指定 date')
  for (let attempt = 0; attempt < 60; attempt++) {
    const date = options.date ?? taipeiDate(randomInt(3, 25))
    // 07:00～20:55，以 5 分鐘為單位
    const startMinute = fixed === undefined ? 7 * 60 + randomInt(0, 168) * 5 : clockMinutes(fixed)
    const startsAt = taipeiInstant(date, startMinute)
    const endsAt = new Date(startsAt.getTime() + duration * MINUTE_MS)
    try {
      // data-modifying CTE 一定會執行完畢，時段與服務對應在同一個陳述式內建立
      const row = await db.one<{ id: string }>(
        `with slot as (
           insert into appointment_slots (starts_at, ends_at, capacity, is_open, internal_note)
           values ($1, $2, $3, $4, $6) returning id
         ), links as (
           insert into slot_services (slot_id, service_id)
           select slot.id, service_id from slot cross join unnest($5::uuid[]) as service_id
         )
         select id from slot`,
        [startsAt, endsAt, capacity, options.isOpen ?? true, [...options.serviceIds], options.internalNote ?? null],
      )
      return {
        id: row.id,
        startsAt,
        endsAt,
        capacity,
        date,
        start: taipeiClock(startsAt).time,
        end: taipeiClock(endsAt).time,
      }
    } catch (error) {
      if (isExclusionViolation(error) && fixed === undefined) continue
      throw error
    }
  }
  throw new Error('連續 60 次都和既有時段重疊，找不到空檔')
}

export interface CreateConsecutiveSlotsOptions extends Omit<CreateSlotOptions, 'durationMinutes'> {
  /** 連續幾個時段（至少 1） */
  count: number
  /** 每個時段的長度，預設 60 分鐘 */
  durationMinutes?: number
}

/**
 * 在同一個台北曆日建立 count 個「前一個結束＝下一個開始」的連續時段（依時間排序回傳）。
 * 一個陳述式建立全部時段與服務對應；任何一個與既有時段重疊時整批不建立，換時間重試。
 */
export async function createConsecutiveSlots(db: E2EDatabase, options: CreateConsecutiveSlotsOptions): Promise<TestSlot[]> {
  const count = options.count
  if (!Number.isInteger(count) || count < 1) throw new Error(`count 必須是正整數：${count}`)
  const capacity = options.capacity ?? 1
  const duration = options.durationMinutes ?? 60
  // 07:00 起、最晚在 21:00 前結束，以 5 分鐘為單位
  const latestStart = 21 * 60 - count * duration
  if (latestStart < 7 * 60) throw new Error(`${count} 個 ${duration} 分鐘的時段放不進 07:00～21:00`)
  for (let attempt = 0; attempt < 60; attempt++) {
    const date = options.date ?? taipeiDate(randomInt(3, 25))
    const startMinute = 7 * 60 + randomInt(0, Math.floor((latestStart - 7 * 60) / 5) + 1) * 5
    const startsAt = taipeiInstant(date, startMinute)
    try {
      const rows = await db.query<{ id: string; starts_at: Date; ends_at: Date }>(
        `with slots as (
           insert into appointment_slots (starts_at, ends_at, capacity, is_open)
           select $1::timestamptz + make_interval(mins => i * $2::int),
                  $1::timestamptz + make_interval(mins => (i + 1) * $2::int),
                  $4, $5
           from generate_series(0, $3::int - 1) as i
           returning id, starts_at, ends_at
         ), links as (
           insert into slot_services (slot_id, service_id)
           select slots.id, service_id from slots cross join unnest($6::uuid[]) as service_id
         )
         select id, starts_at, ends_at from slots order by starts_at`,
        [startsAt, duration, count, capacity, options.isOpen ?? true, [...options.serviceIds]],
      )
      if (rows.length !== count) throw new Error(`預期建立 ${count} 個時段，實際 ${rows.length} 個`)
      return rows.map((row) => ({
        id: row.id,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        capacity,
        date,
        start: taipeiClock(row.starts_at).time,
        end: taipeiClock(row.ends_at).time,
      }))
    } catch (error) {
      if (isExclusionViolation(error)) continue
      throw error
    }
  }
  throw new Error('連續 60 次都和既有時段重疊，找不到空檔')
}

/** 台北曆日加減天數（跨月、跨年以曆日計算） */
export function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  if (year === undefined || month === undefined || day === undefined) throw new Error(`日期格式錯誤：${date}`)
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

/** 某個台北曆日的時段（依開始時間排序），給時段行事曆的 DB 斷言使用 */
export interface DaySlotRow {
  id: string
  start: string
  end: string
  capacity: number
  isOpen: boolean
  internalNote: string | null
  version: number
  /** booking_services.id，依 id 排序 */
  serviceIds: string[]
}

export async function slotsOnDate(db: E2EDatabase, date: string): Promise<DaySlotRow[]> {
  const rows = await db.query<{
    id: string
    start: string
    end: string
    capacity: number
    is_open: boolean
    internal_note: string | null
    version: number
    service_ids: string[] | null
  }>(
    `select s.id,
            to_char(s.starts_at at time zone 'Asia/Taipei', 'HH24:MI') as start,
            to_char(s.ends_at at time zone 'Asia/Taipei', 'HH24:MI') as "end",
            s.capacity, s.is_open, s.internal_note, s.version,
            array(select ss.service_id::text from slot_services ss where ss.slot_id = s.id order by ss.service_id) as service_ids
     from appointment_slots s
     where (s.starts_at at time zone 'Asia/Taipei')::date = $1::date
     order by s.starts_at`,
    [date],
  )
  return rows.map((row) => ({
    id: row.id,
    start: row.start,
    end: row.end,
    capacity: row.capacity,
    isOpen: row.is_open,
    internalNote: row.internal_note,
    version: row.version,
    serviceIds: row.service_ids ?? [],
  }))
}

/** 與某個台北曆日相交的內部行程（internal_schedules），依開始時間排序 */
export interface InternalScheduleRow {
  id: string
  title: string
  note: string | null
  allDay: boolean
  /** 台北時間 HH:mm（整天的行程為 00:00） */
  start: string
  end: string
}

export async function internalSchedulesOnDate(db: E2EDatabase, date: string): Promise<InternalScheduleRow[]> {
  const rows = await db.query<{ id: string; title: string; note: string | null; all_day: boolean; start: string; end: string }>(
    `select id, title, note, all_day,
            to_char(starts_at at time zone 'Asia/Taipei', 'HH24:MI') as start,
            to_char(ends_at at time zone 'Asia/Taipei', 'HH24:MI') as "end"
     from internal_schedules
     where starts_at < (($1::date + 1)::timestamp at time zone 'Asia/Taipei')
       and ends_at > ($1::date::timestamp at time zone 'Asia/Taipei')
     order by starts_at, id`,
    [date],
  )
  return rows.map((row) => ({ id: row.id, title: row.title, note: row.note, allDay: row.all_day, start: row.start, end: row.end }))
}

// ── 預約時間的顯示文字（與 apps/web 的格式一致） ─────────────────

const WEEKDAYS = '日一二三四五六'

export function weekdayOf(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  if (year === undefined || month === undefined || day === undefined) throw new Error(`日期格式錯誤：${date}`)
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? ''
}

/** 時間長度：「2 小時」「1 小時 30 分」「45 分鐘」（lib/duration.ts formatMinutes） */
export function durationText(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours === 0) return `${rest} 分鐘`
  return rest === 0 ? `${hours} 小時` : `${hours} 小時 ${rest} 分`
}

function spanOf(slots: readonly TestSlot[]): { first: TestSlot; last: TestSlot; minutes: number } {
  const first = slots[0]
  const last = slots[slots.length - 1]
  if (!first || !last) throw new Error('至少要有一個時段')
  return { first, last, minutes: Math.round((last.endsAt.getTime() - first.startsAt.getTime()) / MINUTE_MS) }
}

/** 後台曆日：2026/12/11（五） */
export function adminCalendarDay(date: string): string {
  return `${date.replaceAll('-', '/')}（${weekdayOf(date)}）`
}

/**
 * 後台顯示的預約時間（第一個時段開始～最後一個時段結束）：
 * 多個時段「2026/12/11（五）10:00–13:00（3 小時）」；一個時段不加長度。withDate: false 只留時分。
 */
export function adminAppointmentTime(slots: readonly TestSlot[], options: { withDate?: boolean } = {}): string {
  const { first, last, minutes } = spanOf(slots)
  const day = options.withDate === false ? '' : adminCalendarDay(first.date)
  return `${day}${first.start}–${last.end}${slots.length > 1 ? `（${durationText(minutes)}）` : ''}`
}

/** 官網「要預約多久？」的選項名稱：「1 小時」「2 小時（到 12:00）」 */
export function durationOptionName(slots: readonly TestSlot[]): string {
  const { last, minutes } = spanOf(slots)
  return slots.length === 1 ? durationText(minutes) : `${durationText(minutes)}（到 ${last.end}）`
}

/** 官網所選時間的摘要：「12月11日（週五）10:00–12:00，共 2 小時」 */
export function publicRangeSummary(slots: readonly TestSlot[]): string {
  const { first, last, minutes } = spanOf(slots)
  const [, month, day] = first.date.split('-').map(Number)
  return `${month}月${day}日（週${weekdayOf(first.date)}）${first.start}–${last.end}，共 ${durationText(minutes)}`
}

/** 官網確認步驟與回執的時段：「10:00–12:00（共 2 小時）」；一個時段「10:00–11:00」 */
export function publicTimeSpan(slots: readonly TestSlot[]): string {
  const { first, last, minutes } = spanOf(slots)
  return `${first.start}–${last.end}${slots.length > 1 ? `（共 ${durationText(minutes)}）` : ''}`
}

/** 公開時段 API（{ data: { serviceId, window, slots } }）中某個時段的資料（找不到回 undefined） */
export async function getPublicSlot(
  request: APIRequestContext,
  serviceId: string,
  slotId: string,
): Promise<Record<string, unknown> | undefined> {
  const pathname = `${endpoint('GET', ['/api/v1/slots'])}?serviceId=${encodeURIComponent(serviceId)}`
  const { status, body } = await getJson(request, pathname)
  if (status !== 200) throw new Error(`GET /slots 回應 ${status}：${JSON.stringify(body)}`)
  const items = readPath(body, 'data.slots')
  if (!Array.isArray(items)) throw new Error(`GET /slots 的 data.slots 不是清單：${JSON.stringify(body)}`)
  const found: unknown = items.find((item) => isRecord(item) && item.id === slotId)
  return isRecord(found) ? found : undefined
}

/** 公開 API 顯示的剩餘名額 */
export async function publicRemaining(request: APIRequestContext, serviceId: string, slotId: string): Promise<number> {
  const slot = await getPublicSlot(request, serviceId, slotId)
  const remaining = slot?.remaining
  if (typeof remaining !== 'number') throw new Error(`公開時段 ${slotId} 沒有 remaining：${JSON.stringify(slot)}`)
  return remaining
}

// ── 申請 ──────────────────────────────────────────────────

export interface Applicant {
  name: string
  phone: string
  lineId?: string
  note?: string
}

/** 隨機手機號碼（0912345678 形式），避免與其他測試的申請混在一起 */
export function randomMobile(): string {
  return `09${String(randomInt(0, 100_000_000)).padStart(8, '0')}`
}

export interface PublicSubmitResult {
  response: APIResponse
  body: unknown
  idempotencyKey: string
}

/** 以公開 API 送出申請（模擬另一位民眾，與畫面送出的格式相同） */
export async function submitPublicAppointment(
  request: APIRequestContext,
  input: { serviceId: string; slotId: string; applicant: Applicant; idempotencyKey?: string; slotCount?: number },
): Promise<PublicSubmitResult> {
  const idempotencyKey = input.idempotencyKey ?? randomUUID()
  const response = await sendMutation(
    request,
    'POST',
    endpoint('POST', ['/api/v1/appointments']),
    // 與官網表單送出的格式相同（CreateAppointmentDto）
    {
      serviceId: input.serviceId,
      slotId: input.slotId,
      participantName: input.applicant.name,
      phone: input.applicant.phone,
      ...(input.applicant.lineId === undefined ? {} : { lineId: input.applicant.lineId }),
      ...(input.applicant.note === undefined ? {} : { note: input.applicant.note }),
      // 連續預約多個時段（服務需開啟 allowMultiSlot）；未給時 API 預設 1
      ...(input.slotCount === undefined ? {} : { slotCount: input.slotCount }),
    },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  )
  return { response, body: await readJson(response), idempotencyKey }
}

/** 送出申請並要求成功，回傳申請編號 */
export async function createPublicAppointment(
  request: APIRequestContext,
  input: { serviceId: string; slotId: string; applicant: Applicant; slotCount?: number },
): Promise<string> {
  const { response } = await submitPublicAppointment(request, input)
  const body = await expectOk(response, '公開預約申請')
  const reference = readPath(body, 'data.reference')
  if (typeof reference !== 'string') throw new Error(`預約回執沒有 reference：${JSON.stringify(body)}`)
  return reference
}

export interface AppointmentRow {
  id: string
  status: string
  slotId: string
  /** 最後一個時段；只占一個時段時與 slotId 相同 */
  endSlotId: string
  version: number
  serviceNameSnapshot: string
  createdAt: Date
}

export async function findAppointmentByReference(db: E2EDatabase, reference: string): Promise<AppointmentRow | undefined> {
  const row = await db.maybeOne<{
    id: string
    status: string
    slot_id: string
    end_slot_id: string
    version: number
    service_name_snapshot: string
    created_at: Date
  }>(
    `select id, status::text as status, slot_id, end_slot_id, version, service_name_snapshot, created_at
     from appointments where reference = $1`,
    [reference],
  )
  return (
    row && {
      id: row.id,
      status: row.status,
      slotId: row.slot_id,
      endSlotId: row.end_slot_id,
      version: row.version,
      serviceNameSnapshot: row.service_name_snapshot,
      createdAt: row.created_at,
    }
  )
}

/** 某筆預約「狀態變更」紀錄數（驗證取消只發生一次） */
export function countStatusChanges(db: E2EDatabase, appointmentId: string, toStatus: string): Promise<number> {
  return db.count(
    `select count(*)::int as count from appointment_logs
     where appointment_id = $1 and action = 'STATUS_CHANGED' and to_status = $2::appointment_status`,
    [appointmentId, toStatus],
  )
}

/** 預約占用的時段 id（appointment_slot_holds），依時段開始時間排序 */
export async function heldSlotIds(db: E2EDatabase, appointmentId: string): Promise<string[]> {
  const rows = await db.query<{ slot_id: string }>(
    `select h.slot_id from appointment_slot_holds h join appointment_slots s on s.id = h.slot_id
     where h.appointment_id = $1 order by s.starts_at`,
    [appointmentId],
  )
  return rows.map((row) => row.slot_id)
}

/**
 * 直接在 DB 建立 PENDING 預約（例：建立時間在 25 小時前，驗證等待逾 24 小時的提醒）。
 * 一般流程請走 createPublicAppointment；這裡只用在無法經 API 造出的時間條件。
 */
export async function insertPendingAppointment(
  db: E2EDatabase,
  input: { service: BookableServiceInfo; slot: TestSlot; applicant: Applicant; createdAt: Date },
): Promise<{ id: string; reference: string }> {
  const reference = `E2E${randomBytes(4).toString('hex').toUpperCase()}`
  const receipt = {
    reference,
    status: 'PENDING',
    serviceName: input.service.name,
    startsAt: input.slot.startsAt.toISOString(),
    endsAt: input.slot.endsAt.toISOString(),
  }
  const row = await db.one<{ id: string }>(
    `with created as (
       insert into appointments (
         reference, service_id, slot_id, end_slot_id, participant_name, phone_normalized, status,
         service_code_snapshot, service_name_snapshot, slot_starts_at_snapshot, slot_ends_at_snapshot,
         idempotency_key, request_hash, create_receipt, created_at, updated_at
       )
       select $1, bs.id, s.id, s.id, $4, $5, 'PENDING'::appointment_status,
              bs.code, $6, s.starts_at, s.ends_at,
              $7, $8, $9::jsonb, $10, $10
       from booking_services bs, appointment_slots s
       where bs.id = $2 and s.id = $3
       returning id, service_id, slot_id, created_at
     ), hold as (
       -- 名額依 appointment_slot_holds 計算
       insert into appointment_slot_holds (appointment_id, slot_id) select id, slot_id from created
     ), log as (
       insert into appointment_logs (appointment_id, action, to_status, to_slot_id, to_end_slot_id, to_service_id, created_at)
       select id, 'CREATED'::appointment_log_action, 'PENDING'::appointment_status, slot_id, slot_id, service_id, created_at from created
     )
     select id from created`,
    [
      reference,
      input.service.serviceId,
      input.slot.id,
      input.applicant.name,
      input.applicant.phone,
      input.service.name,
      randomUUID(),
      randomBytes(32).toString('hex'),
      JSON.stringify(receipt),
      input.createdAt,
    ],
  )
  return { id: row.id, reference }
}

// ── 公開預約畫面（/appointment） ─────────────────────────────

const STEP_NAMES = ['選擇服務', '日期時段', '聯絡資料', '確認資料'] as const

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 預約表單（aria-label：線上預約，第 N 步：…） */
export function bookingForm(page: Page): Locator {
  return page.getByRole('form', { name: /^線上預約，第 \d 步/ })
}

export async function expectBookingStep(page: Page, step: 1 | 2 | 3 | 4): Promise<void> {
  await expect(page.getByRole('form', { name: `線上預約，第 ${step} 步：${STEP_NAMES[step - 1]}` })).toBeVisible()
}

/** 日期選項的可存取名稱含「YYYY年M月D日」 */
export function dateOptionName(slot: Pick<TestSlot, 'date'>): RegExp {
  const [year, month, day] = slot.date.split('-').map(Number)
  return new RegExp(`${year}年${month}月${day}日`)
}

/**
 * 時段選項的可存取名稱：「HH:mm 到 HH:mm，剩 N 位／已預約／暫停受理」
 * （可連續預約的服務，選取範圍內的時段另加「，已包含在您選的時間內」）
 */
export function slotOptionName(slot: Pick<TestSlot, 'start' | 'end'>, status?: string): RegExp {
  const suffix = status === undefined ? '' : `，${escapeRegExp(status)}`
  return new RegExp(`^${slot.start} 到 ${slot.end}${suffix}`)
}

/**
 * 選取以 label 包住、視覺隱藏的 radio：點 label（使用者實際點的位置），再確認已選取。
 * scope 可為頁面或某個群組（例如「要預約多久？」）。
 */
export async function chooseRadio(scope: Page | Locator, name: string | RegExp): Promise<void> {
  const radio = scope.getByRole('radio', { name })
  // filter({ has }) 的內層 locator 以 label 為起點查詢，必須從頁面層級建立，不能沿用 scope 的鏈
  const root = 'page' in scope ? scope.page() : scope
  await scope.locator('label').filter({ has: root.getByRole('radio', { name }) }).click()
  await expect(radio).toBeChecked()
}

export async function clickNext(page: Page): Promise<void> {
  await bookingForm(page).getByRole('button', { name: '下一步' }).click()
}

export async function fillApplicant(page: Page, applicant: Applicant): Promise<void> {
  await page.getByLabel('姓名').fill(applicant.name)
  await page.getByLabel('聯絡電話').fill(applicant.phone)
  if (applicant.lineId !== undefined) await page.getByLabel('LINE ID').fill(applicant.lineId)
  if (applicant.note !== undefined) await page.getByLabel('備註').fill(applicant.note)
}

/** 從 /appointment 走到第 4 步（確認資料），尚未送出 */
export async function walkToReview(
  page: Page,
  input: { service: BookableServiceInfo; slot: TestSlot; applicant: Applicant },
): Promise<void> {
  await page.goto('/appointment')
  await expectBookingStep(page, 1)
  await chooseRadio(page, new RegExp(escapeRegExp(input.service.name)))
  await clickNext(page)

  await expectBookingStep(page, 2)
  await chooseRadio(page, dateOptionName(input.slot))
  await chooseRadio(page, slotOptionName(input.slot))
  await clickNext(page)

  await expectBookingStep(page, 3)
  await fillApplicant(page, input.applicant)
  await clickNext(page)

  await expectBookingStep(page, 4)
}

/** 以民眾身分開到第 2 步並選好日期，停在時段清單（用來檢查剩餘名額與「已預約」顯示） */
export async function openPublicSlotsOn(page: Page, service: BookableServiceInfo, slot: Pick<TestSlot, 'date'>): Promise<void> {
  await page.goto('/appointment')
  await expectBookingStep(page, 1)
  await chooseRadio(page, new RegExp(escapeRegExp(service.name)))
  await clickNext(page)
  await expectBookingStep(page, 2)
  await chooseRadio(page, dateOptionName(slot))
}

/** 送出成功畫面的申請編號 */
export async function readReceiptReference(page: Page): Promise<string> {
  await expect(page.getByRole('heading', { name: '待宮方確認' })).toBeVisible()
  const value = page.locator('dt', { hasText: '申請編號' }).locator('xpath=following-sibling::dd[1]')
  const reference = (await value.innerText()).trim()
  expect(reference).not.toBe('')
  return reference
}

// ── 後台預約處理 ─────────────────────────────────────────────

/** 從預約列表以編號搜尋並開啟詳細頁 */
export async function openAppointmentFromList(page: Page, reference: string): Promise<void> {
  await page.goto('/admin/appointments')
  const search = page.getByRole('search', { name: '篩選預約' })
  await search.getByLabel('搜尋').fill(reference)
  await search.getByRole('button', { name: '搜尋' }).click()
  // 預約編號欄本身就是詳細頁連結（桌面表格與手機卡片都有）；「查看與處理」按鈕只在手機卡片出現
  await page.getByRole('link', { name: reference, exact: true }).click()
  await expect(page.getByRole('heading', { name: `預約 ${reference}` })).toBeVisible()
}

export type AppointmentAction = '確認預約' | '取消預約' | '不受理' | '標示完成'

/** 在詳細頁執行狀態操作（含確認對話框與原因），等待成功通知 */
export async function changeAppointmentStatus(page: Page, action: AppointmentAction, reason?: string): Promise<void> {
  await page.getByRole('complementary', { name: '預約操作' }).getByRole('button', { name: action }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  if (reason !== undefined) await dialog.getByLabel('原因').fill(reason)
  await dialog.getByRole('button', { name: action }).click()
  await expect(dialog).toBeHidden()
}
