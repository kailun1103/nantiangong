import { addDays, taipeiToday } from '../../src/common/time/taipei-time'
import { runInTransaction, type TransactionClient } from '../../src/database/transactions'
import { lockRowForUpdate } from '../../src/database/locking'
import type { EventPayloadDto } from '../../src/modules/content/dto/payloads.dto'
import { defaultPayload, type JsonRecord } from '../../src/modules/content/validation/payload-validation'
import { richTextFromParagraphs } from '../../src/modules/content/validation/rich-text'
import { buildScheduleRange } from '../../src/modules/internal-schedules/internal-schedule-time'
import { buildSlotRange } from '../../src/modules/slots/slot-time'
import type { AuditService } from '../../src/modules/audit/audit.service'
import {
  ensureEntry,
  runContentSeed,
  SEED_LOCK_SQL,
  SEED_TRANSACTION_TIMEOUT_MS,
  seedSortOrder,
  type ContentSeedReport,
  type SeedDeps,
  type SeedEntryResult,
} from './content-seed'
import {
  DEMO_EVENT_DESCRIPTION,
  DEMO_EVENT_LOCATION,
  DEMO_EVENT_REGISTRATION,
  DEMO_EVENT_SUMMARY,
  DEMO_EVENTS,
  DEMO_INTERNAL_SCHEDULES,
  DEMO_SLOT_CAPACITY,
  DEMO_SLOT_DAYS,
  DEMO_SLOT_NOTE,
  DEMO_SLOT_TIMES,
  DEMO_SPECIAL_DATE_DAYS,
  DEMO_SPECIAL_DATE_SLOT_TIMES,
  DEMO_TITLE_PREFIX,
  type DemoEvent,
} from './demo-content'
import { ORIGINAL_SERVICES } from './original-content'

/*
 * 本機示範資料（npm run db:seed:demo）。只供本機展示，CLI 在 production 拒絕執行。
 * 1. 先跑正式 seed（補齊服務等內容；已存在的不動）。
 * 2. 示範活動：isDemo=true、標題與內容標示「示範」，以 SEED 版本發布；已存在（同 key／slug）就略過，日期不會被改。
 * 3. 為初始六項服務開啟預約（只把仍關閉的打開，遞增版本並記錄）。
 * 4. 從明天起的示範時段：與既有時段重疊就略過，因此同一天重跑不會增加；換日重跑只補上新進入範圍的日期。
 * 不建立任何預約申請或管理員帳號。
 */

const DEMO_SOURCE = 'db:seed:demo'

export interface DemoSeedReport {
  content: ContentSeedReport
  events: SeedEntryResult[]
  // 本次開啟預約的服務 code
  bookingEnabled: string[]
  slotsCreated: number
  slotsSkipped: number
  schedulesCreated: number
  warnings: string[]
}

export function demoEventPayload(event: DemoEvent, today: string, position: number): JsonRecord {
  const fields: Partial<Omit<EventPayloadDto, 'kind'>> = {
    title: `${DEMO_TITLE_PREFIX}${event.title}`,
    date: addDays(today, event.offsetDays),
    startTime: event.startTime,
    endTime: event.endTime,
    location: DEMO_EVENT_LOCATION,
    summary: DEMO_EVENT_SUMMARY,
    description: richTextFromParagraphs(DEMO_EVENT_DESCRIPTION),
    registration: DEMO_EVENT_REGISTRATION,
    isDemo: true,
    sortOrder: seedSortOrder(position),
  }
  return { ...defaultPayload('EVENT'), ...fields, kind: 'EVENT' }
}

interface DemoService {
  id: string
  code: string
  specialDateOnly: boolean
}

async function loadSeededServices(tx: TransactionClient): Promise<DemoService[]> {
  const codes = ORIGINAL_SERVICES.map((service) => service.slug)
  const rows = await tx.bookingService.findMany({
    where: { code: { in: codes } },
    select: { id: true, code: true, specialDateOnly: true },
  })
  // 依原服務順序
  return codes.flatMap((code) => rows.filter((row) => row.code === code))
}

async function enableBooking(tx: TransactionClient, audit: AuditService, services: readonly DemoService[]): Promise<string[]> {
  const enabled: string[] = []
  // 依 id 排序鎖定，與後台更新一致
  for (const service of [...services].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!(await lockRowForUpdate(tx, 'booking_services', service.id))) continue
    const current = await tx.bookingService.findUniqueOrThrow({ where: { id: service.id }, select: { bookingEnabled: true } })
    if (current.bookingEnabled) continue
    await tx.bookingService.update({ where: { id: service.id }, data: { bookingEnabled: true, version: { increment: 1 } } })
    await audit.record(
      {
        actorId: null,
        resourceType: 'booking_service',
        resourceId: service.id,
        action: 'booking_service.updated',
        changes: { bookingEnabled: { from: false, to: true }, source: DEMO_SOURCE },
      },
      tx,
    )
    enabled.push(service.code)
  }
  return services.filter((service) => enabled.includes(service.code)).map((service) => service.code)
}

async function createDemoSlots(
  tx: TransactionClient,
  audit: AuditService,
  services: readonly DemoService[],
  now: Date,
): Promise<{ created: number; skipped: number }> {
  const regular = services.filter((service) => !service.specialDateOnly)
  const tomorrow = addDays(taipeiToday(now), 1)
  let created = 0
  let skipped = 0
  for (let day = 0; day < DEMO_SLOT_DAYS; day += 1) {
    const date = addDays(tomorrow, day)
    const specialToday = services.filter((service) => service.specialDateOnly && DEMO_SPECIAL_DATE_DAYS[service.code] === day)
    for (const time of DEMO_SLOT_TIMES) {
      const range = buildSlotRange(date, time.startTime, time.endTime)
      if (range === undefined || range.startsAt.getTime() <= now.getTime()) continue
      const accepted = [...regular, ...(DEMO_SPECIAL_DATE_SLOT_TIMES.includes(time.startTime) ? specialToday : [])]
      if (accepted.length === 0) continue
      // 與任何既有時段重疊（[start, end)）就略過：重跑不重複，也不動後台建立的時段
      const overlapping = await tx.appointmentSlot.findFirst({
        where: { startsAt: { lt: range.endsAt }, endsAt: { gt: range.startsAt } },
        select: { id: true },
      })
      if (overlapping !== null) {
        skipped += 1
        continue
      }
      const serviceIds = accepted.map((service) => service.id)
      const slot = await tx.appointmentSlot.create({
        data: {
          startsAt: range.startsAt,
          endsAt: range.endsAt,
          capacity: DEMO_SLOT_CAPACITY,
          isOpen: true,
          internalNote: DEMO_SLOT_NOTE,
          createdById: null,
          slotServices: { create: serviceIds.map((serviceId) => ({ serviceId })) },
        },
        select: { id: true, startsAt: true, endsAt: true },
      })
      await audit.record(
        {
          actorId: null,
          resourceType: 'appointment_slot',
          resourceId: slot.id,
          action: 'slot.created',
          changes: {
            startsAt: { from: null, to: slot.startsAt.toISOString() },
            endsAt: { from: null, to: slot.endsAt.toISOString() },
            capacity: { from: null, to: DEMO_SLOT_CAPACITY },
            isOpen: { from: null, to: true },
            serviceIds: { from: null, to: [...serviceIds].sort() },
            source: DEMO_SOURCE,
          },
        },
        tx,
      )
      created += 1
    }
  }
  return { created, skipped }
}

// 示範內部行程：已有同名行程就略過（不論日期），重跑不重複
async function createDemoSchedules(tx: TransactionClient, audit: AuditService, now: Date): Promise<number> {
  const tomorrow = addDays(taipeiToday(now), 1)
  let created = 0
  for (const item of DEMO_INTERNAL_SCHEDULES) {
    const existing = await tx.internalSchedule.findFirst({ where: { title: item.title }, select: { id: true } })
    if (existing !== null) continue
    const result = buildScheduleRange(addDays(tomorrow, item.day), item.allDay, item.startTime, item.endTime)
    if (!result.ok) continue
    const schedule = await tx.internalSchedule.create({
      data: { title: item.title, note: item.note, allDay: item.allDay, ...result.range, createdById: null },
    })
    await audit.record(
      {
        actorId: null,
        resourceType: 'internal_schedule',
        resourceId: schedule.id,
        action: 'internal_schedule.created',
        changes: {
          title: { from: null, to: schedule.title },
          note: { from: null, to: schedule.note },
          allDay: { from: null, to: schedule.allDay },
          startsAt: { from: null, to: schedule.startsAt.toISOString() },
          endsAt: { from: null, to: schedule.endsAt.toISOString() },
          source: DEMO_SOURCE,
        },
      },
      tx,
    )
    created += 1
  }
  return created
}

export async function runDemoSeed(deps: SeedDeps): Promise<DemoSeedReport> {
  const now = deps.now ?? new Date()
  const content = await runContentSeed({ ...deps, now })
  return runInTransaction(
    deps.prisma,
    async (tx) => {
      await tx.$executeRawUnsafe(SEED_LOCK_SQL)
      const warnings: string[] = []
      const today = taipeiToday(now)

      const events: SeedEntryResult[] = []
      for (const [position, event] of DEMO_EVENTS.entries()) {
        const payload = demoEventPayload(event, today, position)
        events.push(
          await ensureEntry(tx, deps.audit, { kind: 'EVENT', key: event.slug, slug: event.slug, draft: payload, published: payload, source: DEMO_SOURCE }, now),
        )
      }

      const services = await loadSeededServices(tx)
      if (services.length < ORIGINAL_SERVICES.length) {
        const found = new Set(services.map((service) => service.code))
        const missing = ORIGINAL_SERVICES.filter((service) => !found.has(service.slug)).map((service) => service.slug)
        warnings.push(`找不到預約服務 ${missing.join('、')}，示範時段不包含這些服務`)
      }
      const bookingEnabled = await enableBooking(tx, deps.audit, services)
      const slots = services.length === 0 ? { created: 0, skipped: 0 } : await createDemoSlots(tx, deps.audit, services, now)
      const schedulesCreated = await createDemoSchedules(tx, deps.audit, now)

      return {
        content,
        events,
        bookingEnabled,
        slotsCreated: slots.created,
        slotsSkipped: slots.skipped,
        schedulesCreated,
        warnings,
      }
    },
    { timeoutMs: SEED_TRANSACTION_TIMEOUT_MS },
  )
}

export function formatDemoSeedReport(report: DemoSeedReport): string[] {
  const createdEvents = report.events.filter((entry) => entry.outcome === 'created')
  const lines = [
    `示範活動：新建立並發布 ${createdEvents.length} 筆（isDemo=true），已存在而略過 ${report.events.length - createdEvents.length} 筆`,
    report.bookingEnabled.length === 0 ? '預約開關：沒有需要開啟的服務' : `預約開關：開啟 ${report.bookingEnabled.join('、')}`,
    `示範時段：新建立 ${report.slotsCreated} 個，與既有時段重疊而略過 ${report.slotsSkipped} 個`,
    `示範內部行程：新建立 ${report.schedulesCreated} 筆`,
  ]
  for (const warning of report.warnings) lines.push(`注意：${warning}`)
  return lines
}
