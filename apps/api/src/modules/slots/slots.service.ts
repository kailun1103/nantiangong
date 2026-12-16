import { Injectable } from '@nestjs/common'
import type { Prisma } from '../../generated/prisma/client'
import { AppError } from '../../common/errors/app-error'
import { addDays, diffDays, taipeiStartOfDay } from '../../common/time/taipei-time'
import { isCheckViolation, isExclusionViolation, isForeignKeyViolation } from '../../database/database-errors'
import { lockRowForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransaction, runInTransactionWithRetry, type TransactionClient } from '../../database/transactions'
import { type AuditActor, AuditService } from '../audit/audit.service'
import {
  ACTIVE_APPOINTMENT_STATUSES,
  type BookingServiceSummary,
  countActiveAppointments,
  countActiveBySlot,
  type DbClient,
  isServiceBookable,
  loadServiceSummaries,
  loadServiceSummary,
  readBookingWindow,
} from '../booking-services/booking-rules'
import type {
  AdminSlotDetailDto,
  AdminSlotDto,
  AdminSlotListQueryDto,
  BatchCreateSlotsDto,
  BulkDeleteSlotsDto,
  CopySlotsDto,
  CreateSlotDto,
  PublicSlotDto,
  PublicSlotsDto,
  PublicSlotsQueryDto,
  SlotBatchItemDto,
  SlotBatchResultDto,
  SlotBulkDeleteResultDto,
  SlotCopyItemDto,
  SlotCopyResultDto,
  UpdateSlotDto,
} from './dto/slot.dto'
import { assertNotBlocked, type BlockingSchedule, findBlockingSchedules } from '../internal-schedules/schedule-blocking'
import { type AcceptedRange, END_BEFORE_START_MESSAGE, judgePlannedRange, slotOverlapMessage } from './slot-plan'
import { buildSlotRange, formatSlotLabel, shiftToDate, taipeiInstant, toSlotClock } from './slot-time'

const OVERLAP_CONSTRAINT = 'appointment_slots_no_overlap'
const ADMIN_LIST_MAX_DAYS = 93
const ADMIN_LIST_MAX_ROWS = 2000
const COPY_MAX_ITEMS = 500
const SLOT_NOT_FOUND = '找不到此時段'
const SLOT_IN_USE_MESSAGE = '此時段有預約紀錄，不能刪除；可以改為關閉'
const COPY_SIBLING_OVERLAP = '與本次複製的其他時段重疊'
const BATCH_SIBLING_OVERLAP = '與本次建立的其他時段重疊'
const SLOT_AUDIT_RESOURCE = 'appointment_slot'

interface TimeRange {
  startsAt: Date
  endsAt: Date
}

const slotWithServices = {
  slotServices: { select: { serviceId: true } },
} satisfies Prisma.AppointmentSlotInclude

type SlotWithServices = Prisma.AppointmentSlotGetPayload<{ include: typeof slotWithServices }>

@Injectable()
export class SlotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- 公開 ----

  async listPublic(query: PublicSlotsQueryDto, now: Date = new Date()): Promise<PublicSlotsDto> {
    if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
      throw AppError.validation({ to: ['結束日期不可早於開始日期'] })
    }
    const service = await loadServiceSummary(this.prisma, query.serviceId)
    if (service === undefined) throw new AppError('NOT_FOUND', '找不到此服務')
    if (!isServiceBookable(service)) throw new AppError('SERVICE_UNAVAILABLE')

    const window = await readBookingWindow(this.prisma, now)
    const base = { serviceId: service.id, window: { from: window.from, to: window.to } }
    const from = query.from !== undefined && query.from > window.from ? query.from : window.from
    const to = query.to !== undefined && query.to < window.to ? query.to : window.to
    if (from > to) return { ...base, slots: [] }

    const slots = await this.prisma.appointmentSlot.findMany({
      where: {
        startsAt: { gte: taipeiStartOfDay(from), lt: taipeiStartOfDay(addDays(to, 1)), gt: now },
        slotServices: { some: { serviceId: service.id } },
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      select: { id: true, startsAt: true, endsAt: true, capacity: true, isOpen: true },
    })
    const counts = await countActiveBySlot(this.prisma, slots.map((slot) => slot.id))
    return {
      ...base,
      slots: slots.map((slot): PublicSlotDto => {
        const remaining = slot.isOpen ? Math.max(0, slot.capacity - (counts.get(slot.id) ?? 0)) : 0
        return {
          id: slot.id,
          ...toSlotClock(slot.startsAt, slot.endsAt),
          startsAt: slot.startsAt.toISOString(),
          endsAt: slot.endsAt.toISOString(),
          remaining,
          status: !slot.isOpen ? 'CLOSED' : remaining === 0 ? 'FULL' : 'AVAILABLE',
        }
      }),
    }
  }

  // ---- 後台查詢 ----

  async listAdmin(query: AdminSlotListQueryDto): Promise<AdminSlotDto[]> {
    if (query.from > query.to) throw AppError.validation({ to: ['結束日期不可早於開始日期'] })
    if (diffDays(query.from, query.to) >= ADMIN_LIST_MAX_DAYS) {
      throw AppError.validation({ to: [`日期區間最長 ${ADMIN_LIST_MAX_DAYS} 天`] })
    }
    const slots = await this.prisma.appointmentSlot.findMany({
      where: {
        startsAt: { gte: taipeiStartOfDay(query.from), lt: taipeiStartOfDay(addDays(query.to, 1)) },
        ...(query.serviceId === undefined ? {} : { slotServices: { some: { serviceId: query.serviceId } } }),
      },
      include: slotWithServices,
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: ADMIN_LIST_MAX_ROWS,
    })
    return this.toAdminSlots(this.prisma, slots)
  }

  async getAdmin(id: string, client: DbClient = this.prisma): Promise<AdminSlotDetailDto> {
    const slot = await client.appointmentSlot.findUnique({ where: { id }, include: slotWithServices })
    if (slot === null) throw new AppError('NOT_FOUND', SLOT_NOT_FOUND)
    const [dto] = await this.toAdminSlots(client, [slot])
    if (dto === undefined) throw new AppError('NOT_FOUND', SLOT_NOT_FOUND)
    const services = await serviceMap(client)
    // 占用此時段的有效預約（含從較早時段連續占用到此時段的預約）
    const active = await client.appointment.findMany({
      where: { slotHolds: { some: { slotId: id } }, status: { in: [...ACTIVE_APPOINTMENT_STATUSES] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        reference: true,
        participantName: true,
        status: true,
        serviceId: true,
        slot: { select: { startsAt: true } },
        endSlot: { select: { endsAt: true } },
        _count: { select: { slotHolds: true } },
      },
    })
    return {
      ...dto,
      activeAppointments: active.map(({ slot: first, endSlot, _count, ...appointment }) => {
        const clock = toSlotClock(first.startsAt, endSlot.endsAt)
        return {
          ...appointment,
          serviceName: services.get(appointment.serviceId)?.name ?? '',
          startTime: clock.startTime,
          endTime: clock.endTime,
          slotCount: Math.max(1, _count.slotHolds),
        }
      }),
      updatedBy: await this.lastEditor(client, id, slot.createdById),
    }
  }

  // ---- 後台變更 ----

  async create(dto: CreateSlotDto, actorId: string, requestId: string | undefined, now: Date = new Date()): Promise<AdminSlotDetailDto> {
    const range = buildSlotRange(dto.date, dto.startTime, dto.endTime)
    if (range === undefined) throw AppError.validation({ endTime: ['結束時間必須晚於開始時間'] })
    if (range.startsAt.getTime() <= now.getTime()) throw AppError.validation({ startTime: ['不能建立已開始的時段'] })
    const serviceIds = dto.serviceIds.map((id) => id.toLowerCase())

    try {
      const slotId = await runInTransactionWithRetry(this.prisma, async (tx) => {
        await assertServicesExist(tx, serviceIds)
        await assertNoOverlap(tx, range, undefined)
        await assertNotBlocked(tx, range)
        const slot = await tx.appointmentSlot.create({
          data: {
            startsAt: range.startsAt,
            endsAt: range.endsAt,
            capacity: dto.capacity ?? 1,
            isOpen: dto.isOpen ?? true,
            internalNote: dto.internalNote ?? null,
            createdById: actorId,
            slotServices: { create: serviceIds.map((serviceId) => ({ serviceId })) },
          },
        })
        await this.audit.record(
          {
            actorId,
            resourceType: SLOT_AUDIT_RESOURCE,
            resourceId: slot.id,
            action: 'slot.created',
            changes: {
              startsAt: { from: null, to: slot.startsAt.toISOString() },
              endsAt: { from: null, to: slot.endsAt.toISOString() },
              capacity: { from: null, to: slot.capacity },
              isOpen: { from: null, to: slot.isOpen },
              serviceIds: { from: null, to: [...serviceIds].sort() },
            },
            requestId: requestId ?? null,
          },
          tx,
        )
        return slot.id
      })
      return await this.getAdmin(slotId)
    } catch (error) {
      throw await this.translateSlotError(error, range, undefined)
    }
  }

  async update(
    id: string,
    dto: UpdateSlotDto,
    actorId: string,
    requestId: string | undefined,
    now: Date = new Date(),
  ): Promise<AdminSlotDetailDto> {
    let attemptedRange: TimeRange | undefined
    try {
      await runInTransactionWithRetry(this.prisma, async (tx) => {
        // 與申請、改期相同：先 FOR UPDATE 鎖時段，再計數有效預約
        if (!(await lockRowForUpdate(tx, 'appointment_slots', id))) throw new AppError('NOT_FOUND', SLOT_NOT_FOUND)
        const slot = await tx.appointmentSlot.findUniqueOrThrow({ where: { id }, include: slotWithServices })
        if (slot.version !== dto.expectedVersion) throw new AppError('EDIT_CONFLICT')

        const changes: Record<string, { from: unknown; to: unknown }> = {}
        const data: Prisma.AppointmentSlotUncheckedUpdateInput = {}

        // 時間：有任何預約紀錄後固定
        if (dto.date !== undefined || dto.startTime !== undefined || dto.endTime !== undefined) {
          const clock = toSlotClock(slot.startsAt, slot.endsAt)
          const range = buildSlotRange(dto.date ?? clock.date, dto.startTime ?? clock.startTime, dto.endTime ?? clock.endTime)
          if (range === undefined) throw AppError.validation({ endTime: ['結束時間必須晚於開始時間'] })
          const moved =
            range.startsAt.getTime() !== slot.startsAt.getTime() || range.endsAt.getTime() !== slot.endsAt.getTime()
          if (moved) {
            if (await hasAppointmentHistory(tx, id)) {
              throw AppError.validation({ startTime: ['此時段已有預約紀錄，起訖時間不能修改；請改用預約改期'] })
            }
            if (range.startsAt.getTime() <= now.getTime()) throw AppError.validation({ startTime: ['不能改到已開始的時間'] })
            attemptedRange = range
            await assertNoOverlap(tx, range, id)
            // 只在時間有變動時檢查內部行程：已在行程內的時段仍可修改名額、開關等設定
            await assertNotBlocked(tx, range)
            data.startsAt = range.startsAt
            data.endsAt = range.endsAt
            changes.startsAt = { from: slot.startsAt.toISOString(), to: range.startsAt.toISOString() }
            changes.endsAt = { from: slot.endsAt.toISOString(), to: range.endsAt.toISOString() }
          }
        }

        // 名額：不得低於目前有效預約數（已在時段鎖內計數）
        if (dto.capacity !== undefined && dto.capacity !== slot.capacity) {
          const active = await countActiveAppointments(tx, id)
          if (dto.capacity < active) {
            throw AppError.validation({ capacity: [`名額不可低於目前有效預約數（${active} 筆）`] })
          }
          data.capacity = dto.capacity
          changes.capacity = { from: slot.capacity, to: dto.capacity }
        }

        // 開關：關閉只停止新申請，既有預約保留
        if (dto.isOpen !== undefined && dto.isOpen !== slot.isOpen) {
          data.isOpen = dto.isOpen
          changes.isOpen = { from: slot.isOpen, to: dto.isOpen }
        }

        if (dto.internalNote !== undefined && dto.internalNote !== slot.internalNote) {
          data.internalNote = dto.internalNote
          changes.internalNote = { from: slot.internalNote, to: dto.internalNote }
        }

        if (dto.serviceIds !== undefined) {
          const serviceChange = await applyServiceChange(tx, slot, dto.serviceIds)
          if (serviceChange !== undefined) changes.serviceIds = serviceChange
        }

        if (Object.keys(changes).length === 0) return
        await tx.appointmentSlot.update({ where: { id }, data: { ...data, version: { increment: 1 } } })
        await this.audit.record(
          {
            actorId,
            resourceType: SLOT_AUDIT_RESOURCE,
            resourceId: id,
            action: 'slot.updated',
            changes,
            requestId: requestId ?? null,
          },
          tx,
        )
      })
    } catch (error) {
      if (attemptedRange === undefined) throw error
      throw await this.translateSlotError(error, attemptedRange, id)
    }
    return this.getAdmin(id)
  }

  // 複製選定時段的設定到多個日期；每個項目獨立建立，衝突項目逐項回報
  async copy(dto: CopySlotsDto, actorId: string, requestId: string | undefined, now: Date = new Date()): Promise<SlotCopyResultDto> {
    const sourceIds = [...new Set(dto.sourceSlotIds.map((id) => id.toLowerCase()))]
    const targetDates = [...new Set(dto.targetDates)].sort()
    if (sourceIds.length * targetDates.length > COPY_MAX_ITEMS) {
      throw AppError.validation({ targetDates: [`一次最多產生 ${COPY_MAX_ITEMS} 個時段，請減少時段或日期`] })
    }
    const sources = await this.prisma.appointmentSlot.findMany({
      where: { id: { in: sourceIds } },
      include: slotWithServices,
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    })
    if (sources.length !== sourceIds.length) throw AppError.validation({ sourceSlotIds: ['包含不存在的時段'] })

    interface PlannedItem {
      source: SlotWithServices
      targetDate: string
      range: TimeRange
    }
    const planned: PlannedItem[] = []
    for (const targetDate of targetDates) {
      for (const source of sources) {
        planned.push({ source, targetDate, range: shiftToDate(source.startsAt, source.endsAt, targetDate) })
      }
    }
    planned.sort((a, b) => a.range.startsAt.getTime() - b.range.startsAt.getTime() || a.source.id.localeCompare(b.source.id))

    // 一次讀出整段期間的既有時段與內部行程，在記憶體比對重疊；實際建立時仍由資料庫限制把關
    const { existing, schedules } = await this.loadPlanningContext(planned.map((item) => item.range))

    const items: SlotCopyItemDto[] = []
    // 本次複製已接受的項目（預覽：預計建立，id 為 null；執行：已建立）。
    // 與 existing（複製前就存在的時段）分開，執行與預覽才會回報相同的衝突訊息
    const accepted: AcceptedRange[] = []
    const createdIds: string[] = []
    for (const item of planned) {
      const base = {
        sourceSlotId: item.source.id,
        targetDate: item.targetDate,
        ...pickClock(item.range),
        startsAt: item.range.startsAt.toISOString(),
        endsAt: item.range.endsAt.toISOString(),
      }
      const verdict = judgePlannedRange(item.range, { now, existing, schedules, accepted, siblingMessage: COPY_SIBLING_OVERLAP })
      if (verdict.status !== 'OK') {
        items.push({ ...base, ...verdict, createdSlotId: null })
        continue
      }
      if (dto.dryRun) {
        accepted.push({ ...item.range, id: null })
        items.push({ ...base, status: 'READY', message: null, conflictSlotIds: [], conflictScheduleIds: [], createdSlotId: null })
        continue
      }
      try {
        const created = await runInTransaction(this.prisma, (tx) =>
          tx.appointmentSlot.create({
            data: {
              startsAt: item.range.startsAt,
              endsAt: item.range.endsAt,
              capacity: item.source.capacity,
              isOpen: item.source.isOpen,
              internalNote: item.source.internalNote,
              createdById: actorId,
              slotServices: { create: item.source.slotServices.map(({ serviceId }) => ({ serviceId })) },
            },
            select: { id: true, startsAt: true, endsAt: true },
          }),
        )
        accepted.push(created)
        createdIds.push(created.id)
        items.push({ ...base, status: 'CREATED', message: null, conflictSlotIds: [], conflictScheduleIds: [], createdSlotId: created.id })
      } catch (error) {
        // 併發建立的重疊時段：逐項回報，不中斷其他項目
        items.push({ ...base, ...(await this.concurrentConflict(error, item.range)), createdSlotId: null })
      }
    }

    if (!dto.dryRun) {
      await this.audit.record({
        actorId,
        resourceType: SLOT_AUDIT_RESOURCE,
        resourceId: null,
        action: 'slot.copied',
        changes: {
          sourceSlotIds: sourceIds,
          targetDates,
          createdSlotIds: createdIds,
          failedCount: items.length - createdIds.length,
        },
        requestId: requestId ?? null,
      })
    }
    const okCount = items.filter((item) => item.status === 'READY' || item.status === 'CREATED').length
    return { dryRun: dto.dryRun, items, okCount, failedCount: items.length - okCount }
  }

  // 同一天建立多個時段（快速排一天）；每個項目獨立建立，衝突項目逐項回報
  async batchCreate(
    dto: BatchCreateSlotsDto,
    actorId: string,
    requestId: string | undefined,
    now: Date = new Date(),
  ): Promise<SlotBatchResultDto> {
    const serviceIds = dto.serviceIds.map((id) => id.toLowerCase())
    await assertServicesExist(this.prisma, serviceIds)

    const planned = dto.items
      .map((item) => ({
        startTime: item.startTime,
        endTime: item.endTime,
        startsAt: taipeiInstant(dto.date, item.startTime),
        endsAt: taipeiInstant(dto.date, item.endTime),
      }))
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.endsAt.getTime() - b.endsAt.getTime())
    const { existing, schedules } = await this.loadPlanningContext(planned.filter((item) => item.endsAt > item.startsAt))

    const items: SlotBatchItemDto[] = []
    const accepted: AcceptedRange[] = []
    const createdIds: string[] = []
    for (const item of planned) {
      const range = { startsAt: item.startsAt, endsAt: item.endsAt }
      const base = {
        startTime: item.startTime,
        endTime: item.endTime,
        startsAt: item.startsAt.toISOString(),
        endsAt: item.endsAt.toISOString(),
      }
      if (item.endsAt.getTime() <= item.startsAt.getTime()) {
        items.push({
          ...base,
          status: 'INVALID',
          message: END_BEFORE_START_MESSAGE,
          conflictSlotIds: [],
          conflictScheduleIds: [],
          createdSlotId: null,
        })
        continue
      }
      const verdict = judgePlannedRange(range, { now, existing, schedules, accepted, siblingMessage: BATCH_SIBLING_OVERLAP })
      if (verdict.status !== 'OK') {
        items.push({ ...base, ...verdict, createdSlotId: null })
        continue
      }
      if (dto.dryRun) {
        accepted.push({ ...range, id: null })
        items.push({ ...base, status: 'READY', message: null, conflictSlotIds: [], conflictScheduleIds: [], createdSlotId: null })
        continue
      }
      try {
        const created = await runInTransaction(this.prisma, (tx) =>
          tx.appointmentSlot.create({
            data: {
              startsAt: range.startsAt,
              endsAt: range.endsAt,
              capacity: dto.capacity ?? 1,
              isOpen: dto.isOpen ?? true,
              internalNote: dto.internalNote ?? null,
              createdById: actorId,
              slotServices: { create: serviceIds.map((serviceId) => ({ serviceId })) },
            },
            select: { id: true, startsAt: true, endsAt: true },
          }),
        )
        accepted.push(created)
        createdIds.push(created.id)
        items.push({ ...base, status: 'CREATED', message: null, conflictSlotIds: [], conflictScheduleIds: [], createdSlotId: created.id })
      } catch (error) {
        items.push({ ...base, ...(await this.concurrentConflict(error, range)), createdSlotId: null })
      }
    }

    if (!dto.dryRun) {
      await this.audit.record({
        actorId,
        resourceType: SLOT_AUDIT_RESOURCE,
        resourceId: null,
        action: 'slot.batch_created',
        changes: { date: dto.date, createdSlotIds: createdIds, failedCount: items.length - createdIds.length },
        requestId: requestId ?? null,
      })
    }
    const okCount = items.filter((item) => item.status === 'READY' || item.status === 'CREATED').length
    return { dryRun: dto.dryRun, items, okCount, failedCount: items.length - okCount }
  }

  // 刪除時段：只有從未有預約紀錄的時段可以刪除，否則只能關閉
  async remove(id: string, expectedVersion: number, actorId: string, requestId: string | undefined): Promise<void> {
    try {
      await runInTransactionWithRetry(this.prisma, async (tx) => {
        // 與申請、改期相同：先 FOR UPDATE 鎖時段，再檢查預約紀錄
        if (!(await lockRowForUpdate(tx, 'appointment_slots', id))) throw new AppError('NOT_FOUND', SLOT_NOT_FOUND)
        const slot = await tx.appointmentSlot.findUniqueOrThrow({ where: { id }, include: slotWithServices })
        if (slot.version !== expectedVersion) throw new AppError('EDIT_CONFLICT')
        if (await hasAppointmentHistory(tx, id)) throw new AppError('SLOT_IN_USE', SLOT_IN_USE_MESSAGE)
        await tx.appointmentSlot.delete({ where: { id } })
        await this.audit.record(
          {
            actorId,
            resourceType: SLOT_AUDIT_RESOURCE,
            resourceId: id,
            action: 'slot.deleted',
            changes: deletedSnapshot(slot),
            requestId: requestId ?? null,
          },
          tx,
        )
      })
    } catch (error) {
      // 預約紀錄的外鍵（RESTRICT）擋下刪除：與事先檢查相同結果
      if (isForeignKeyViolation(error)) throw new AppError('SLOT_IN_USE', SLOT_IN_USE_MESSAGE)
      throw error
    }
  }

  // 一次刪除多個時段（復原「新增」用）；每個時段各自判斷，不檢查版本
  async bulkDelete(dto: BulkDeleteSlotsDto, actorId: string, requestId: string | undefined): Promise<SlotBulkDeleteResultDto> {
    const ids = [...new Set(dto.slotIds.map((id) => id.toLowerCase()))]
    const deletedIds: string[] = []
    const deletedSlots: Array<Record<string, unknown>> = []
    const skipped: SlotBulkDeleteResultDto['skipped'] = []
    for (const id of ids) {
      let outcome: 'NOT_FOUND' | 'IN_USE' | SlotWithServices
      try {
        outcome = await runInTransactionWithRetry(this.prisma, async (tx) => {
          if (!(await lockRowForUpdate(tx, 'appointment_slots', id))) return 'NOT_FOUND' as const
          const slot = await tx.appointmentSlot.findUniqueOrThrow({ where: { id }, include: slotWithServices })
          if (await hasAppointmentHistory(tx, id)) return 'IN_USE' as const
          await tx.appointmentSlot.delete({ where: { id } })
          return slot
        })
      } catch (error) {
        if (!isForeignKeyViolation(error)) throw error
        outcome = 'IN_USE'
      }
      if (outcome === 'NOT_FOUND') {
        skipped.push({ id, reason: 'NOT_FOUND', message: SLOT_NOT_FOUND })
      } else if (outcome === 'IN_USE') {
        skipped.push({ id, reason: 'IN_USE', message: SLOT_IN_USE_MESSAGE })
      } else {
        deletedIds.push(id)
        deletedSlots.push({ id, ...slotSnapshot(outcome) })
      }
    }

    await this.audit.record({
      actorId,
      resourceType: SLOT_AUDIT_RESOURCE,
      resourceId: null,
      action: 'slot.bulk_deleted',
      changes: {
        deletedIds,
        skipped: skipped.map(({ id, reason }) => ({ id, reason })),
        slots: deletedSlots,
      },
      requestId: requestId ?? null,
    })
    return { deletedIds, skipped }
  }

  // ---- 內部 ----

  // 複製／批次建立：一次讀出涵蓋所有項目的既有時段與內部行程
  private async loadPlanningContext(
    ranges: readonly TimeRange[],
  ): Promise<{ existing: Array<{ id: string; startsAt: Date; endsAt: Date }>; schedules: BlockingSchedule[] }> {
    if (ranges.length === 0) return { existing: [], schedules: [] }
    const window = {
      startsAt: new Date(Math.min(...ranges.map((range) => range.startsAt.getTime()))),
      endsAt: new Date(Math.max(...ranges.map((range) => range.endsAt.getTime()))),
    }
    const [existing, schedules] = await Promise.all([
      // 依開始時間排序：衝突訊息與 conflictSlotIds 的順序固定（與預覽站相同）
      this.prisma.appointmentSlot.findMany({
        where: { startsAt: { lt: window.endsAt }, endsAt: { gt: window.startsAt } },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        select: { id: true, startsAt: true, endsAt: true },
      }),
      findBlockingSchedules(this.prisma, window),
    ])
    return { existing, schedules }
  }

  // 逐項建立時被併發建立的重疊時段擋下：改為回報衝突，不中斷其他項目
  private async concurrentConflict(
    error: unknown,
    range: TimeRange,
  ): Promise<{ status: 'CONFLICT'; message: string; conflictSlotIds: string[]; conflictScheduleIds: string[] }> {
    if (!isExclusionViolation(error, OVERLAP_CONSTRAINT)) throw error
    const concurrent = await findOverlapping(this.prisma, range, undefined)
    return {
      status: 'CONFLICT',
      message: slotOverlapMessage(concurrent),
      conflictSlotIds: concurrent.map((slot) => slot.id),
      conflictScheduleIds: [],
    }
  }

  // 最後一次建立或修改此時段的稽核操作者；複製建立的時段沒有個別紀錄，退回 created_by
  private async lastEditor(client: DbClient, id: string, createdById: string | null): Promise<AuditActor | null> {
    const latest = await this.audit.latestActors(SLOT_AUDIT_RESOURCE, [id], ['slot.created', 'slot.updated'], client)
    if (latest.has(id)) return latest.get(id) ?? null
    if (createdById === null) return null
    return client.adminUser.findUnique({ where: { id: createdById }, select: { id: true, displayName: true } })
  }

  private async toAdminSlots(client: DbClient, slots: SlotWithServices[]): Promise<AdminSlotDto[]> {
    if (slots.length === 0) return []
    const ids = slots.map((slot) => slot.id)
    // 預約紀錄以占用計算（多時段預約的每個時段都算）；改期離開的時段由紀錄的第一／最後時段判斷
    const [services, activeCounts, totals, movedAway, movedAwayEnd, movedTo, movedToEnd] = await Promise.all([
      serviceMap(client),
      countActiveBySlot(client, ids),
      client.appointmentSlotHold.groupBy({ by: ['slotId'], where: { slotId: { in: ids } }, _count: { _all: true } }),
      client.appointmentLog.groupBy({ by: ['fromSlotId'], where: { fromSlotId: { in: ids } }, _count: { _all: true } }),
      client.appointmentLog.groupBy({ by: ['fromEndSlotId'], where: { fromEndSlotId: { in: ids } }, _count: { _all: true } }),
      client.appointmentLog.groupBy({ by: ['toSlotId'], where: { toSlotId: { in: ids } }, _count: { _all: true } }),
      client.appointmentLog.groupBy({ by: ['toEndSlotId'], where: { toEndSlotId: { in: ids } }, _count: { _all: true } }),
    ])
    const totalBySlot = new Map(totals.map((group) => [group.slotId, group._count._all]))
    const movedBySlot = new Map<string | null, number>(movedAway.map((group) => [group.fromSlotId, group._count._all]))
    for (const group of movedAwayEnd) {
      movedBySlot.set(group.fromEndSlotId, (movedBySlot.get(group.fromEndSlotId) ?? 0) + group._count._all)
    }
    // 可刪除：沒有占用，也不被任何預約紀錄（改期前後的第一／最後時段）引用（與 hasAppointmentHistory 相同規則）
    const loggedSlots = new Set<string | null>([
      ...movedAway.map((group) => group.fromSlotId),
      ...movedAwayEnd.map((group) => group.fromEndSlotId),
      ...movedTo.map((group) => group.toSlotId),
      ...movedToEnd.map((group) => group.toEndSlotId),
    ])
    const order = [...services.keys()]

    return slots.map((slot) => {
      const active = activeCounts.get(slot.id) ?? 0
      const total = totalBySlot.get(slot.id) ?? 0
      const slotServices = slot.slotServices
        .map(({ serviceId }) => services.get(serviceId))
        .filter((service): service is BookingServiceSummary => service !== undefined)
        .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      return {
        id: slot.id,
        ...toSlotClock(slot.startsAt, slot.endsAt),
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        capacity: slot.capacity,
        isOpen: slot.isOpen,
        internalNote: slot.internalNote,
        services: slotServices.map((service) => ({ id: service.id, code: service.code, name: service.name })),
        activeCount: active,
        remaining: Math.max(0, slot.capacity - active),
        appointmentCount: total,
        timeLocked: total > 0 || (movedBySlot.get(slot.id) ?? 0) > 0,
        deletable: total === 0 && !loggedSlots.has(slot.id),
        version: slot.version,
        createdAt: slot.createdAt.toISOString(),
        updatedAt: slot.updatedAt.toISOString(),
      }
    })
  }

  // 資料庫限制違反轉成清楚的業務錯誤；其他錯誤原樣回傳給呼叫端拋出
  private async translateSlotError(error: unknown, range: TimeRange, excludeId: string | undefined): Promise<unknown> {
    if (isExclusionViolation(error, OVERLAP_CONSTRAINT)) {
      const conflicts = await findOverlapping(this.prisma, range, excludeId)
      return overlapError(conflicts)
    }
    if (isCheckViolation(error)) return AppError.validation({ endTime: ['結束時間必須晚於開始時間'] })
    return error
  }
}

// ---- 共用函式 ----

async function serviceMap(client: DbClient): Promise<Map<string, BookingServiceSummary>> {
  const summaries = await loadServiceSummaries(client)
  return new Map(summaries.map((summary) => [summary.id, summary]))
}

async function assertServicesExist(client: DbClient, serviceIds: readonly string[]): Promise<void> {
  if (serviceIds.length === 0) return
  const found = await client.bookingService.count({ where: { id: { in: [...serviceIds] } } })
  if (found !== new Set(serviceIds).size) throw AppError.validation({ serviceIds: ['包含不存在的服務'] })
}

async function findOverlapping(
  client: DbClient,
  range: TimeRange,
  excludeId: string | undefined,
): Promise<Array<{ id: string; startsAt: Date; endsAt: Date }>> {
  return client.appointmentSlot.findMany({
    where: {
      startsAt: { lt: range.endsAt },
      endsAt: { gt: range.startsAt },
      ...(excludeId === undefined ? {} : { id: { not: excludeId } }),
    },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: { id: true, startsAt: true, endsAt: true },
  })
}

// 事先檢查以提供清楚訊息；併發時仍由 EXCLUDE 限制保證
async function assertNoOverlap(tx: TransactionClient, range: TimeRange, excludeId: string | undefined): Promise<void> {
  const conflicts = await findOverlapping(tx, range, excludeId)
  if (conflicts.length > 0) throw overlapError(conflicts)
}

function overlapError(conflicts: ReadonlyArray<{ startsAt: Date; endsAt: Date }>): AppError {
  const labels = conflicts.map((slot) => formatSlotLabel(slot.startsAt, slot.endsAt)).join('、')
  const message = labels === '' ? '此時間與既有時段重疊' : `此時間與既有時段重疊：${labels}`
  return new AppError('SLOT_OVERLAP', { message, fieldErrors: { startTime: [message] } })
}

// 時段目前（或曾以終態）被預約占用、或曾是改期前後的第一／最後時段時，起訖時間固定。
// 多時段預約改期離開後，原本中間的時段不再固定：預約紀錄只以第一與最後時段顯示時間，改動中間時段不影響紀錄
async function hasAppointmentHistory(client: DbClient, slotId: string): Promise<boolean> {
  const holds = await client.appointmentSlotHold.count({ where: { slotId } })
  if (holds > 0) return true
  const logs = await client.appointmentLog.count({
    where: { OR: [{ fromSlotId: slotId }, { toSlotId: slotId }, { fromEndSlotId: slotId }, { toEndSlotId: slotId }] },
  })
  return logs > 0
}

// 更新接受的服務；移除仍有有效預約的服務時拒絕並列出預約編號。呼叫前時段已鎖定
async function applyServiceChange(
  tx: TransactionClient,
  slot: SlotWithServices,
  requested: readonly string[],
): Promise<{ from: string[]; to: string[] } | undefined> {
  const current = new Set(slot.slotServices.map(({ serviceId }) => serviceId))
  const next = new Set(requested.map((id) => id.toLowerCase()))
  const removed = [...current].filter((id) => !next.has(id))
  const added = [...next].filter((id) => !current.has(id))
  if (removed.length === 0 && added.length === 0) return undefined

  if (added.length > 0) await assertServicesExist(tx, added)
  if (removed.length > 0) {
    const affected = await tx.appointment.findMany({
      where: {
        slotHolds: { some: { slotId: slot.id } },
        serviceId: { in: removed },
        status: { in: [...ACTIVE_APPOINTMENT_STATUSES] },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { reference: true },
    })
    if (affected.length > 0) {
      const references = affected.map((appointment) => appointment.reference).join('、')
      throw AppError.validation({
        serviceIds: [`要移除的服務仍有 ${affected.length} 筆有效預約（${references}），請先改期或取消`],
      })
    }
    await tx.slotService.deleteMany({ where: { slotId: slot.id, serviceId: { in: removed } } })
  }
  if (added.length > 0) {
    await tx.slotService.createMany({ data: added.map((serviceId) => ({ slotId: slot.id, serviceId })) })
  }
  return { from: [...current].sort(), to: [...next].sort() }
}

// 刪除前的時段設定，供稽核紀錄追溯
function slotSnapshot(slot: SlotWithServices): Record<string, unknown> {
  return {
    startsAt: slot.startsAt.toISOString(),
    endsAt: slot.endsAt.toISOString(),
    capacity: slot.capacity,
    isOpen: slot.isOpen,
    internalNote: slot.internalNote,
    serviceIds: slot.slotServices.map(({ serviceId }) => serviceId).sort(),
  }
}

function deletedSnapshot(slot: SlotWithServices): Record<string, { from: unknown; to: null }> {
  return Object.fromEntries(Object.entries(slotSnapshot(slot)).map(([key, value]) => [key, { from: value, to: null }]))
}

function pickClock(range: TimeRange): { startTime: string; endTime: string } {
  const clock = toSlotClock(range.startsAt, range.endsAt)
  return { startTime: clock.startTime, endTime: clock.endTime }
}

