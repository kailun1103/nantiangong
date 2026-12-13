import { existsSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { Client, Pool } from 'pg'
import { redactDatabaseUrl } from '../e2e/support/env.ts'
import { LoadSetupError, type LoadEnvironment } from './options.ts'
import { runNodeStep } from './processes.ts'

/*
 * 壓測資料準備：重建 nantiangong_load → migrate → 示範 seed → 建立壓測專用時段。
 *
 * 不直接呼叫 E2E 的 prepareE2EEnvironment：它的安全檢查要求 DB 名稱含 e2e 或 test，
 * 壓測的 nantiangong_load 會被拒絕；這裡改用「名稱必須含 load、只能是本機」的同等檢查（options.ts）。
 * 也不經 npm run db:migrate／db:seed：那兩個 script 會先跑 prisma generate 改寫 apps/api/src/generated，
 * 和同時在跑的其他測試互相干擾；Prisma Client 已存在，直接以 node 執行 Prisma CLI 與 seed 檔。
 *
 * 示範 seed（seed-demo.ts）會先跑正式 seed，再加上示範活動、為六項服務開啟預約、建立明天起 21 天的示範時段，
 * 讓官網頁面與時段查詢有接近實際的資料量。它拒絕在 production 執行，因此這一步以 NODE_ENV=development 執行。
 */

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000

/** 示範 seed 建立的一般服務（不限特定日期），情境 B 輪流查詢，情境 C、P 用第一個 */
export const GENERAL_SERVICE_SLUGS = ['buyun-jigai', 'mingpan', 'jishi'] as const
/** 示範 seed 建立的即將舉行活動 */
const EVENT_SLUG = 'demo-qifu'
/** 保護測試的時段名額：夠大，通過限流的請求都能成功，結果只反映限流 */
const PROTECTION_SLOT_CAPACITY = 100_000

export interface ServiceFixture {
  readonly slug: string
  /** booking_services.id（公開 API 的 serviceId） */
  readonly serviceId: string
}

export interface SlotFixture {
  readonly id: string
  readonly capacity: number
  /** 台北時間，例如 2026-12-14 06:00–06:15 */
  readonly label: string
}

export interface LoadFixtures {
  readonly services: readonly ServiceFixture[]
  readonly bookingService: ServiceFixture
  /** 情境 C：名額有限的時段 */
  readonly bookingSlots: readonly SlotFixture[]
  /** 情境 P：名額很大的時段 */
  readonly protectionSlot: SlotFixture
  /** 情境 A 的頁面 */
  readonly pagePaths: readonly string[]
}

export async function prepareDatabase(environment: LoadEnvironment, logFile: string, log: (message: string) => void): Promise<void> {
  log(`重建資料庫 ${redactDatabaseUrl(environment.databaseUrl)}`)
  await recreateDatabase(environment)
  resetStorage(environment)

  const apiRoot = path.join(environment.repoRoot, 'apps', 'api')
  const prismaCli = path.join(environment.repoRoot, 'node_modules', 'prisma', 'build', 'index.js')
  if (!existsSync(prismaCli)) throw new LoadSetupError(`找不到 Prisma CLI（${prismaCli}），請確認依賴已安裝`)
  const env = { ...process.env, ...environment.serverEnv }

  log('套用 migrations（prisma migrate deploy）')
  await runNodeStep('migrate', [prismaCli, 'migrate', 'deploy'], { cwd: apiRoot, env, logFile })
  log('建立示範資料（prisma/seed-demo.ts：正式內容＋示範活動＋示範時段）')
  await runNodeStep('seed-demo', ['-r', '@swc-node/register', 'prisma/seed-demo.ts'], {
    cwd: apiRoot,
    env: { ...env, NODE_ENV: 'development' },
    logFile,
  })
}

async function recreateDatabase(environment: LoadEnvironment): Promise<void> {
  const maintenanceUrl = new URL(environment.databaseUrl)
  maintenanceUrl.pathname = '/postgres'
  const client = new Client({ connectionString: maintenanceUrl.toString() })
  try {
    await client.connect()
  } catch (error) {
    throw new LoadSetupError(
      `無法連到測試 PostgreSQL（${redactDatabaseUrl(maintenanceUrl.toString())}）：${errorMessage(error)}。請先執行 npm run infra:test:up`,
    )
  }
  try {
    // 名稱已在 options.ts 驗證只含英數字與底線且含 load，可安全加引號拼入 DDL（DDL 不支援參數）
    const quoted = `"${environment.databaseName}"`
    await client.query(`DROP DATABASE IF EXISTS ${quoted} WITH (FORCE)`)
    await client.query(`CREATE DATABASE ${quoted}`)
  } finally {
    await client.end()
  }
}

function resetStorage(environment: LoadEnvironment): void {
  const allowedParent = path.join(environment.repoRoot, 'storage-test', 'e2e')
  const relative = path.relative(allowedParent, environment.storageRoot)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new LoadSetupError(`拒絕清空 ${environment.storageRoot}：必須位於 ${allowedParent} 之下`)
  }
  rmSync(environment.storageRoot, { recursive: true, force: true })
  mkdirSync(environment.mediaRoot, { recursive: true })
  mkdirSync(environment.backupRoot, { recursive: true })
}

// ── 壓測專用資料 ─────────────────────────────────────────

export function openDatabase(environment: LoadEnvironment): Pool {
  return new Pool({ connectionString: environment.databaseUrl, max: 4, application_name: 'nantiangong-load-test' })
}

export async function createFixtures(db: Pool, bookingCapacities: readonly number[]): Promise<LoadFixtures> {
  const serviceRows = await db.query<{ id: string; slug: string; booking_enabled: boolean }>(
    `select bs.id, ce.slug, bs.booking_enabled
     from booking_services bs join content_entries ce on ce.id = bs.content_entry_id
     where ce.kind = 'SERVICE' and ce.slug = any($1::text[]) and ce.published_revision_id is not null`,
    [[...GENERAL_SERVICE_SLUGS]],
  )
  const services = GENERAL_SERVICE_SLUGS.map((slug) => {
    const row = serviceRows.rows.find((candidate) => candidate.slug === slug)
    if (row === undefined) throw new LoadSetupError(`示範 seed 後找不到已發布的服務 ${slug}`)
    if (!row.booking_enabled) throw new LoadSetupError(`服務 ${slug} 沒有開放預約（示範 seed 應已開啟）`)
    return { slug, serviceId: row.id }
  })
  const bookingService = services[0]
  if (bookingService === undefined) throw new LoadSetupError('沒有可預約的服務')

  // 示範時段在 09:30 之後；壓測時段放在清晨，不會和示範時段重疊（DB 禁止任何時段重疊）
  const bookingDate = taipeiDate(2)
  const bookingSlots: SlotFixture[] = []
  for (const [index, capacity] of bookingCapacities.entries()) {
    bookingSlots.push(await insertSlot(db, bookingService.serviceId, bookingDate, 6 * 60 + index * 15, 15, capacity))
  }
  const protectionSlot = await insertSlot(db, bookingService.serviceId, taipeiDate(3), 6 * 60, 15, PROTECTION_SLOT_CAPACITY)

  const event = await db.query<{ slug: string }>(
    `select slug from content_entries
     where kind = 'EVENT' and slug = $1 and published_revision_id is not null and archived_at is null`,
    [EVENT_SLUG],
  )
  if (event.rows.length !== 1) throw new LoadSetupError(`示範 seed 後找不到已發布的活動 ${EVENT_SLUG}`)

  return {
    services,
    bookingService,
    bookingSlots,
    protectionSlot,
    pagePaths: ['/', '/events', `/events/${EVENT_SLUG}`, `/services/${bookingService.slug}`],
  }
}

async function insertSlot(
  db: Pool,
  serviceId: string,
  date: string,
  startMinute: number,
  durationMinutes: number,
  capacity: number,
): Promise<SlotFixture> {
  const startsAt = taipeiInstant(date, startMinute)
  const endsAt = new Date(startsAt.getTime() + durationMinutes * MINUTE_MS)
  // data-modifying CTE 一定會執行完畢，時段與服務對應在同一個陳述式內建立
  const result = await db.query<{ id: string }>(
    `with slot as (
       insert into appointment_slots (starts_at, ends_at, capacity, is_open, internal_note)
       values ($1, $2, $3, true, '壓力測試時段') returning id
     ), links as (
       insert into slot_services (slot_id, service_id) select slot.id, $4::uuid from slot
     )
     select id from slot`,
    [startsAt, endsAt, capacity, serviceId],
  )
  const id = result.rows[0]?.id
  if (id === undefined) throw new LoadSetupError('建立壓測時段失敗')
  return { id, capacity, label: `${date} ${clock(startMinute)}–${clock(startMinute + durationMinutes)}` }
}

export interface SlotUsage {
  readonly slotId: string
  readonly capacity: number
  /** 有效預約（PENDING、CONFIRMED）占用數，與 API 判斷額滿的方式相同 */
  readonly activeHolds: number
  /** 以此時段為第一個時段的預約筆數（不分狀態） */
  readonly appointments: number
}

export async function readSlotUsage(db: Pool, slotIds: readonly string[]): Promise<SlotUsage[]> {
  const result = await db.query<{ id: string; capacity: number; active_holds: number; appointments: number }>(
    `select s.id, s.capacity,
            (select count(*)::int from appointment_slot_holds h join appointments a on a.id = h.appointment_id
              where h.slot_id = s.id and a.status in ('PENDING', 'CONFIRMED')) as active_holds,
            (select count(*)::int from appointments a where a.slot_id = s.id) as appointments
     from appointment_slots s where s.id = any($1::uuid[])`,
    [[...slotIds]],
  )
  return slotIds.map((slotId) => {
    const row = result.rows.find((candidate) => candidate.id === slotId)
    if (row === undefined) throw new Error(`找不到時段 ${slotId}`)
    return { slotId, capacity: row.capacity, activeHolds: row.active_holds, appointments: row.appointments }
  })
}

export async function countAppointmentsByReference(db: Pool, references: readonly string[]): Promise<number> {
  if (references.length === 0) return 0
  const result = await db.query<{ count: number }>(
    'select count(*)::int as count from appointments where reference = any($1::text[])',
    [[...references]],
  )
  return result.rows[0]?.count ?? 0
}

// ── 時間 ────────────────────────────────────────────────

function taipeiDate(offsetDays: number, now: Date = new Date()): string {
  return new Date(now.getTime() + TAIPEI_OFFSET_MS + offsetDays * 24 * 60 * MINUTE_MS).toISOString().slice(0, 10)
}

function taipeiInstant(date: string, minuteOfDay: number): Date {
  const [year, month, day] = date.split('-').map(Number)
  if (year === undefined || month === undefined || day === undefined) throw new Error(`日期格式錯誤：${date}`)
  return new Date(Date.UTC(year, month - 1, day, 0, minuteOfDay) - TAIPEI_OFFSET_MS)
}

function clock(minuteOfDay: number): string {
  return `${String(Math.floor(minuteOfDay / 60)).padStart(2, '0')}:${String(minuteOfDay % 60).padStart(2, '0')}`
}

function errorMessage(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) return errorMessage(error.errors[0])
  return error instanceof Error ? error.message : String(error)
}
