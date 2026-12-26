import { Injectable } from '@nestjs/common'
import type { AppointmentStatus } from '../../generated/prisma/enums'
import { AppError } from '../../common/errors/app-error'
import { toSkipTake } from '../../common/http/pagination.dto'
import { formatTaipeiDateTime, taipeiToday } from '../../common/time/taipei-time'
import { lockRowForUpdate, lockRowsForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransactionWithRetry } from '../../database/transactions'
import { AuditService } from '../audit/audit.service'
import {
  type BookingServiceSummary,
  countActiveAppointments,
  type DbClient,
  findSlotRunIds,
  isActiveStatus,
  isServiceBookable,
  loadServiceSummaries,
  loadServiceSummary,
  loadSlotRun,
  lockBookingServicesForShare,
} from '../booking-services/booking-rules'
import { toSlotClock } from '../slots/slot-time'
import {
  allowedTargetStatuses,
  appointmentWithSlot,
  buildAppointmentOrderBy,
  buildAppointmentWhere,
  toDetail,
  toListItem,
  toServiceRef,
  toSlotRef,
} from './appointment-mapper'
import { buildCsv } from './csv'
import {
  type AppointmentDetailDto,
  type AppointmentFilterQueryDto,
  type AppointmentListItemDto,
  type AppointmentLogDto,
  EXPORT_ROW_LIMIT,
  type RescheduleAppointmentDto,
  type UpdateAppointmentNotesDto,
  type UpdateAppointmentStatusDto,
} from './dto/appointment.dto'

const NOT_FOUND_MESSAGE = '找不到此預約'
const REASON_REQUIRED: ReadonlySet<AppointmentStatus> = new Set(['CANCELLED', 'REJECTED'])

const STATUS_LABELS: Readonly<Record<AppointmentStatus, string>> = {
  PENDING: '待確認',
  CONFIRMED: '已確認',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REJECTED: '不受理',
}

const CSV_HEADER = [
  '預約編號',
  '狀態',
  '服務',
  '申請時服務',
  '預約日期',
  '開始',
  '結束',
  '服務對象姓名',
  '電話',
  'LINE ID',
  '民眾備註',
  '內部備註',
  '申請時間',
  '最後更新',
] as const

export interface CsvExport {
  filename: string
  content: string
}

// 後台預約處理。所有影響名額的操作都遵守同一鎖定順序：
// booking_services（FOR SHARE，改期時）→ appointment_slots（FOR UPDATE，依 id）→ appointments（FOR UPDATE）。
// 一筆預約可占多個連續時段（appointment_slot_holds），狀態變更與改期都會鎖住它占用的每個時段
@Injectable()
export class AppointmentAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(
    query: AppointmentFilterQueryDto,
    now: Date = new Date(),
  ): Promise<{ items: AppointmentListItemDto[]; total: number }> {
    const where = buildAppointmentWhere(query, now)
    const [total, rows, services] = await Promise.all([
      this.prisma.appointment.count({ where }),
      this.prisma.appointment.findMany({
        where,
        include: appointmentWithSlot,
        orderBy: buildAppointmentOrderBy(query),
        ...toSkipTake(query),
      }),
      serviceMap(this.prisma),
    ])
    return { items: rows.map((row) => toListItem(row, services, now)), total }
  }

  async get(id: string, client: DbClient = this.prisma, now: Date = new Date()): Promise<AppointmentDetailDto> {
    const appointment = await client.appointment.findUnique({ where: { id }, include: appointmentWithSlot })
    if (appointment === null) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
    return toDetail(appointment, await serviceMap(client), now)
  }

  async logs(id: string): Promise<AppointmentLogDto[]> {
    const exists = await this.prisma.appointment.count({ where: { id } })
    if (exists === 0) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
    const slotSelect = { select: { id: true, startsAt: true, endsAt: true } } as const
    const [logs, services] = await Promise.all([
      this.prisma.appointmentLog.findMany({
        where: { appointmentId: id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: {
          actor: { select: { id: true, displayName: true } },
          fromSlot: slotSelect,
          toSlot: slotSelect,
          fromEndSlot: slotSelect,
          toEndSlot: slotSelect,
        },
      }),
      serviceMap(this.prisma),
    ])
    return logs.map((log) => ({
      id: log.id,
      action: log.action,
      actor: log.actor,
      fromStatus: log.fromStatus,
      toStatus: log.toStatus,
      fromSlot: log.fromSlot === null ? null : toSlotRef(log.fromSlot),
      toSlot: log.toSlot === null ? null : toSlotRef(log.toSlot),
      fromEndSlot: endSlotRef(log.fromEndSlot, log.fromSlot),
      toEndSlot: endSlotRef(log.toEndSlot, log.toSlot),
      fromService: log.fromServiceId === null ? null : toServiceRef(services, log.fromServiceId),
      toService: log.toServiceId === null ? null : toServiceRef(services, log.toServiceId),
      reason: log.reason,
      createdAt: log.createdAt.toISOString(),
    }))
  }

  // 確認／不受理／取消／完成。鎖占用的時段再鎖預約，檢查版本與狀態機；終態不能再轉換，名額只釋放一次
  async updateStatus(
    id: string,
    dto: UpdateAppointmentStatusDto,
    actorId: string,
    now: Date = new Date(),
  ): Promise<AppointmentDetailDto> {
    const reason = dto.reason ?? null
    if (REASON_REQUIRED.has(dto.status) && reason === null) {
      throw AppError.validation({ reason: ['請填寫原因'] })
    }
    return runInTransactionWithRetry(this.prisma, async (tx) => {
      const before = await readHeldSlots(tx, id)
      if (before === null) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      await lockRowsForUpdate(tx, 'appointment_slots', before.heldSlotIds)
      if (!(await lockRowForUpdate(tx, 'appointments', id))) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      const current = await tx.appointment.findUniqueOrThrow({ where: { id }, include: appointmentWithSlot })
      if (current.version !== dto.expectedVersion || !sameHeldSlots(current, before)) throw new AppError('EDIT_CONFLICT')
      assertNotErased(current)

      const allowed = allowedTargetStatuses(current.status, current.slot.startsAt, now)
      if (!allowed.includes(dto.status)) {
        const message =
          dto.status === 'COMPLETED' && current.status === 'CONFIRMED'
            ? '時段尚未開始，還不能標記完成'
            : `目前狀態「${STATUS_LABELS[current.status]}」不能變更為「${STATUS_LABELS[dto.status]}」`
        throw new AppError('INVALID_TRANSITION', message)
      }

      await tx.appointment.update({ where: { id }, data: { status: dto.status, version: { increment: 1 } } })
      await tx.appointmentLog.create({
        data: {
          appointmentId: id,
          action: 'STATUS_CHANGED',
          actorId,
          fromStatus: current.status,
          toStatus: dto.status,
          reason,
        },
      })
      return this.get(id, tx, now)
    })
  }

  // 改期：鎖新服務（FOR SHARE）→ 目前占用與新的時段（依 id，同一時段只鎖一次）→ 預約；任何檢查失敗時整筆不變。
  // 新安排可以是從 slotId 起連續 slotCount 個時段；目前已占用的時段不受「已關閉／已開始」限制
  async reschedule(
    id: string,
    dto: RescheduleAppointmentDto,
    actorId: string,
    now: Date = new Date(),
  ): Promise<AppointmentDetailDto> {
    const serviceId = dto.serviceId.toLowerCase()
    const slotId = dto.slotId.toLowerCase()
    return runInTransactionWithRetry(this.prisma, async (tx) => {
      const before = await readHeldSlots(tx, id)
      if (before === null) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      // 未提供時維持目前的時段數，避免只換服務或舊版畫面送出的請求把多時段預約默默縮成一個時段
      const slotCount = dto.slotCount ?? before.heldSlotIds.length
      const multi = slotCount > 1
      const lockedServices = await lockBookingServicesForShare(tx, [serviceId])
      const targetIds = await findSlotRunIds(tx, slotId, slotCount)
      await lockRowsForUpdate(tx, 'appointment_slots', [...before.heldSlotIds, ...targetIds])
      if (!(await lockRowForUpdate(tx, 'appointments', id))) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      const current = await tx.appointment.findUniqueOrThrow({ where: { id }, include: appointmentWithSlot })
      if (current.version !== dto.expectedVersion || !sameHeldSlots(current, before)) throw new AppError('EDIT_CONFLICT')
      assertNotErased(current)
      if (!isActiveStatus(current.status)) {
        throw new AppError('INVALID_TRANSITION', '只有待確認或已確認的預約可以改期')
      }
      const sameService = serviceId === current.serviceId
      const sameArrangement = slotId === current.slotId && slotCount === before.heldSlotIds.length
      if (sameArrangement && sameService) throw AppError.validation({ slotId: ['新的安排與目前相同'] })

      if (lockedServices.length === 0) throw AppError.validation({ serviceId: ['找不到此服務'] })
      // 換成其他服務時，該服務必須仍開放預約；維持原服務時允許（下架或暫停的服務，宮方仍可人工處理既有預約）
      if (!sameService || multi) {
        const service = await loadServiceSummary(tx, serviceId)
        if (!sameService && (service === undefined || !isServiceBookable(service))) throw new AppError('SERVICE_UNAVAILABLE')
        // 多個時段需服務允許連續預約；維持原服務且不比目前長時允許（設定關閉前已約好的預約仍可人工調整或縮短）
        const notLonger = sameService && slotCount <= before.heldSlotIds.length
        if (multi && service?.allowMultiSlot !== true && !notLonger) {
          throw AppError.validation({ slotCount: ['此服務一次只能預約一個時段'] })
        }
      }

      const run = await loadSlotRun(tx, targetIds, slotId, serviceId)
      const first = run[0]
      const last = run.at(-1)
      if (first === undefined || last === undefined) throw new AppError('NOT_FOUND', '找不到指定的時段')
      if (run.length < slotCount) {
        throw new AppError('SLOT_CLOSED', '從新時段開始沒有足夠的連續時段，請減少時段數或重新選擇')
      }
      const held = new Set(before.heldSlotIds)
      for (const slot of run) {
        if (!slot.acceptsService) throw new AppError('SLOT_CLOSED', '新時段不提供所選服務，請重新選擇')
        if (!held.has(slot.id)) {
          if (!slot.isOpen) throw new AppError('SLOT_CLOSED', '新時段已關閉，請重新選擇')
          if (slot.startsAt.getTime() <= now.getTime()) throw new AppError('SLOT_CLOSED', '新時段已開始，請重新選擇')
        }
        // 扣除這筆原本的占用（例如同一時段只換服務、或新舊時間有重疊）
        const active = await countActiveAppointments(tx, slot.id, id)
        if (active >= slot.capacity) throw new AppError('SLOT_FULL', '新時段名額已滿，原預約保持不變')
      }

      await tx.appointmentSlotHold.deleteMany({ where: { appointmentId: id } })
      await tx.appointmentSlotHold.createMany({ data: run.map((slot) => ({ appointmentId: id, slotId: slot.id })) })
      await tx.appointment.update({
        where: { id },
        data: { slotId: first.id, endSlotId: last.id, serviceId, status: 'PENDING', version: { increment: 1 } },
      })
      await tx.appointmentLog.create({
        data: {
          appointmentId: id,
          action: 'RESCHEDULED',
          actorId,
          fromStatus: current.status,
          toStatus: 'PENDING',
          fromSlotId: current.slotId,
          fromEndSlotId: current.endSlotId,
          toSlotId: first.id,
          toEndSlotId: last.id,
          fromServiceId: current.serviceId,
          toServiceId: serviceId,
          reason: dto.reason,
        },
      })
      return this.get(id, tx, now)
    })
  }

  // 內部備註不影響名額，只鎖預約本身；紀錄不保存備註內容
  async updateNotes(id: string, dto: UpdateAppointmentNotesDto, actorId: string): Promise<AppointmentDetailDto> {
    return runInTransactionWithRetry(this.prisma, async (tx) => {
      if (!(await lockRowForUpdate(tx, 'appointments', id))) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      const current = await tx.appointment.findUniqueOrThrow({ where: { id }, select: { version: true, internalNote: true, personalDataErasedAt: true } })
      if (current.version !== dto.expectedVersion) throw new AppError('EDIT_CONFLICT')
      assertNotErased(current)
      if (current.internalNote !== dto.internalNote) {
        await tx.appointment.update({
          where: { id },
          data: { internalNote: dto.internalNote, version: { increment: 1 } },
        })
        await tx.appointmentLog.create({ data: { appointmentId: id, action: 'NOTE_UPDATED', actorId } })
      }
      return this.get(id, tx)
    })
  }

  // 管理員匯出：與列表相同篩選；audit 只記篩選範圍與筆數，不含個資或關鍵字內容
  async exportCsv(
    query: AppointmentFilterQueryDto,
    actorId: string,
    requestId: string | undefined,
    now: Date = new Date(),
  ): Promise<CsvExport> {
    const where = buildAppointmentWhere(query, now)
    const total = await this.prisma.appointment.count({ where })
    if (total > EXPORT_ROW_LIMIT) {
      throw AppError.validation(
        { from: [`符合條件的預約共 ${total} 筆，超過匯出上限 ${EXPORT_ROW_LIMIT} 筆，請縮小日期範圍`] },
        `符合條件的預約共 ${total} 筆，超過匯出上限 ${EXPORT_ROW_LIMIT} 筆，請縮小日期範圍`,
      )
    }
    const [rows, services] = await Promise.all([
      this.prisma.appointment.findMany({
        where,
        include: appointmentWithSlot,
        orderBy: buildAppointmentOrderBy(query),
        take: EXPORT_ROW_LIMIT,
      }),
      serviceMap(this.prisma),
    ])
    const content = buildCsv(
      CSV_HEADER,
      rows.map((row) => {
        const clock = toSlotClock(row.slot.startsAt, row.endSlot.endsAt)
        return [
          row.reference,
          STATUS_LABELS[row.status],
          services.get(row.serviceId)?.name ?? '',
          row.serviceNameSnapshot,
          clock.date,
          clock.startTime,
          clock.endTime,
          row.participantName,
          row.phoneNormalized,
          row.lineId,
          row.note,
          row.internalNote,
          formatTaipeiDateTime(row.createdAt),
          formatTaipeiDateTime(row.updatedAt),
        ]
      }),
    )
    await this.audit.record({
      actorId,
      resourceType: 'appointment',
      resourceId: null,
      action: 'appointment.exported',
      changes: {
        filters: {
          from: query.from ?? null,
          to: query.to ?? null,
          status: query.status ?? null,
          serviceId: query.serviceId ?? null,
          overdue: query.overdue ?? false,
          hasKeyword: query.q !== undefined && query.q !== '',
          sort: query.sort ?? 'startsAt',
          order: query.order ?? 'asc',
        },
        count: rows.length,
      },
      requestId: requestId ?? null,
    })
    return { filename: `appointments-${taipeiToday(now).replaceAll('-', '')}.csv`, content }
  }
}

// 個資已刪除的預約只留作統計，不能再變更或加註
function assertNotErased(appointment: { personalDataErasedAt: Date | null }): void {
  if (appointment.personalDataErasedAt !== null) throw new AppError('INVALID_TRANSITION', '這筆預約的個人資料已刪除，不能再變更')
}

async function serviceMap(client: DbClient): Promise<Map<string, BookingServiceSummary>> {
  const summaries = await loadServiceSummaries(client)
  return new Map(summaries.map((summary) => [summary.id, summary]))
}

interface HeldSlots {
  slotId: string
  endSlotId: string
  // 目前占用的時段 id（已排序）
  heldSlotIds: string[]
}

// 鎖定前先讀出預約占用的時段，決定要鎖哪些時段列；鎖定後以 sameHeldSlots 確認期間沒有被改期
async function readHeldSlots(client: DbClient, id: string): Promise<HeldSlots | null> {
  const row = await client.appointment.findUnique({
    where: { id },
    select: { slotId: true, endSlotId: true, slotHolds: { select: { slotId: true } } },
  })
  if (row === null) return null
  const heldSlotIds = row.slotHolds.map((hold) => hold.slotId).sort()
  return { slotId: row.slotId, endSlotId: row.endSlotId, heldSlotIds: heldSlotIds.length > 0 ? heldSlotIds : [row.slotId] }
}

function sameHeldSlots(current: { slotId: string; endSlotId: string }, before: HeldSlots): boolean {
  return current.slotId === before.slotId && current.endSlotId === before.endSlotId
}

// 紀錄的最後一個時段；加入多時段前的紀錄沒有，與第一個時段相同
function endSlotRef(
  endSlot: { id: string; startsAt: Date; endsAt: Date } | null,
  firstSlot: { id: string; startsAt: Date; endsAt: Date } | null,
): AppointmentLogDto['fromEndSlot'] {
  const slot = endSlot ?? firstSlot
  return slot === null ? null : toSlotRef(slot)
}
