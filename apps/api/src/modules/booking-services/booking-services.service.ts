import { Injectable } from '@nestjs/common'
import { Prisma } from '../../generated/prisma/client'
import { AppError } from '../../common/errors/app-error'
import { PrismaService } from '../../database/prisma.service'
import { lockRowForUpdate } from '../../database/locking'
import { runInTransactionWithRetry } from '../../database/transactions'
import { type AuditActor, AuditService } from '../audit/audit.service'
import {
  ACTIVE_APPOINTMENT_STATUSES,
  type BookingServiceSummary,
  type DbClient,
  isServiceBookable,
  loadServiceSummaries,
  loadServiceSummary,
} from './booking-rules'
import type { BookingServiceDto, UpdateBookingServiceDto } from './dto/booking-service.dto'

interface ServiceStatsRow {
  service_id: string
  future_slot_count: number
  future_open_slot_count: number
  future_active_appointment_count: number
}

interface ServiceStats {
  futureSlotCount: number
  futureOpenSlotCount: number
  futureActiveAppointmentCount: number
}

const EMPTY_STATS: ServiceStats = { futureSlotCount: 0, futureOpenSlotCount: 0, futureActiveAppointmentCount: 0 }

const AUDIT_RESOURCE = 'booking_service'
const UPDATED_ACTION = 'booking_service.updated'

@Injectable()
export class BookingServicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // 全部預約服務（含未發布、已封存、預約關閉）
  async list(now: Date = new Date()): Promise<BookingServiceDto[]> {
    const summaries = await loadServiceSummaries(this.prisma)
    const ids = summaries.map((summary) => summary.id)
    const stats = await loadServiceStats(this.prisma, ids, now)
    const updaters = await this.audit.latestActors(AUDIT_RESOURCE, ids, [UPDATED_ACTION])
    return summaries.map((summary) =>
      toBookingServiceDto(summary, stats.get(summary.id) ?? EMPTY_STATS, updaters.get(summary.id) ?? null),
    )
  }

  async get(id: string, now: Date = new Date()): Promise<BookingServiceDto> {
    return this.load(this.prisma, id, now)
  }

  // 只改預約政策（開關、特殊日期、可連續預約多個時段）；與內容草稿無關。FOR UPDATE 鎖服務列並檢查版本
  async update(
    id: string,
    dto: UpdateBookingServiceDto,
    actorId: string,
    requestId: string | undefined,
  ): Promise<BookingServiceDto> {
    if (dto.bookingEnabled === undefined && dto.specialDateOnly === undefined && dto.allowMultiSlot === undefined) {
      throw AppError.validation({ bookingEnabled: ['請至少修改一個設定'] })
    }
    return runInTransactionWithRetry(this.prisma, async (tx) => {
      if (!(await lockRowForUpdate(tx, 'booking_services', id))) throw new AppError('NOT_FOUND', '找不到此預約服務')
      const current = await tx.bookingService.findUniqueOrThrow({ where: { id } })
      if (current.version !== dto.expectedVersion) throw new AppError('EDIT_CONFLICT')

      const changes: Record<string, { from: boolean; to: boolean }> = {}
      if (dto.bookingEnabled !== undefined && dto.bookingEnabled !== current.bookingEnabled) {
        changes.bookingEnabled = { from: current.bookingEnabled, to: dto.bookingEnabled }
      }
      if (dto.specialDateOnly !== undefined && dto.specialDateOnly !== current.specialDateOnly) {
        changes.specialDateOnly = { from: current.specialDateOnly, to: dto.specialDateOnly }
      }
      // 關閉只影響之後的新申請；既有的多時段預約保留
      if (dto.allowMultiSlot !== undefined && dto.allowMultiSlot !== current.allowMultiSlot) {
        changes.allowMultiSlot = { from: current.allowMultiSlot, to: dto.allowMultiSlot }
      }
      // 值沒有變化時不遞增版本、不寫紀錄
      if (Object.keys(changes).length === 0) return this.load(tx, id, new Date())

      await tx.bookingService.update({
        where: { id },
        data: {
          ...(dto.bookingEnabled === undefined ? {} : { bookingEnabled: dto.bookingEnabled }),
          ...(dto.specialDateOnly === undefined ? {} : { specialDateOnly: dto.specialDateOnly }),
          ...(dto.allowMultiSlot === undefined ? {} : { allowMultiSlot: dto.allowMultiSlot }),
          version: { increment: 1 },
        },
      })
      await this.audit.record(
        {
          actorId,
          resourceType: AUDIT_RESOURCE,
          resourceId: id,
          action: UPDATED_ACTION,
          changes,
          requestId: requestId ?? null,
        },
        tx,
      )
      return this.load(tx, id, new Date())
    })
  }

  private async load(client: DbClient, id: string, now: Date): Promise<BookingServiceDto> {
    const summary = await loadServiceSummary(client, id)
    if (summary === undefined) throw new AppError('NOT_FOUND', '找不到此預約服務')
    const stats = await loadServiceStats(client, [id], now)
    const updaters = await this.audit.latestActors(AUDIT_RESOURCE, [id], [UPDATED_ACTION], client)
    return toBookingServiceDto(summary, stats.get(id) ?? EMPTY_STATS, updaters.get(id) ?? null)
  }
}

async function loadServiceStats(client: DbClient, ids: readonly string[], now: Date): Promise<Map<string, ServiceStats>> {
  const result = new Map<string, ServiceStats>()
  if (ids.length === 0) return result
  const rows = await client.$queryRaw<ServiceStatsRow[]>(Prisma.sql`
    SELECT bs."id"::text AS "service_id",
      (SELECT COUNT(*)::int FROM "slot_services" ss JOIN "appointment_slots" s ON s."id" = ss."slot_id"
        WHERE ss."service_id" = bs."id" AND s."starts_at" > ${now}) AS "future_slot_count",
      (SELECT COUNT(*)::int FROM "slot_services" ss JOIN "appointment_slots" s ON s."id" = ss."slot_id"
        WHERE ss."service_id" = bs."id" AND s."starts_at" > ${now} AND s."is_open") AS "future_open_slot_count",
      (SELECT COUNT(*)::int FROM "appointments" a JOIN "appointment_slots" s ON s."id" = a."end_slot_id"
        WHERE a."service_id" = bs."id" AND s."ends_at" > ${now}
          AND a."status"::text = ANY(${[...ACTIVE_APPOINTMENT_STATUSES]}::text[])) AS "future_active_appointment_count"
    FROM "booking_services" bs
    WHERE bs."id" = ANY(${[...ids]}::uuid[])
  `)
  for (const row of rows) {
    result.set(row.service_id, {
      futureSlotCount: row.future_slot_count,
      futureOpenSlotCount: row.future_open_slot_count,
      futureActiveAppointmentCount: row.future_active_appointment_count,
    })
  }
  return result
}

function toBookingServiceDto(summary: BookingServiceSummary, stats: ServiceStats, updatedBy: AuditActor | null): BookingServiceDto {
  return {
    id: summary.id,
    code: summary.code,
    contentEntryId: summary.contentEntryId,
    name: summary.name,
    slug: summary.slug,
    publicStatus: summary.publicStatus,
    bookingEnabled: summary.bookingEnabled,
    specialDateOnly: summary.specialDateOnly,
    allowMultiSlot: summary.allowMultiSlot,
    bookable: isServiceBookable(summary),
    futureSlotCount: stats.futureSlotCount,
    futureOpenSlotCount: stats.futureOpenSlotCount,
    futureActiveAppointmentCount: stats.futureActiveAppointmentCount,
    version: summary.version,
    updatedAt: summary.updatedAt.toISOString(),
    updatedBy,
  }
}
