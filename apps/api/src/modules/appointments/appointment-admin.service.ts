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
  isActiveStatus,
  isServiceBookable,
  loadServiceSummaries,
  loadServiceSummary,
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
// booking_services（FOR SHARE，改期時）→ appointment_slots（FOR UPDATE，依 id）→ appointments（FOR UPDATE）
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
      fromService: log.fromServiceId === null ? null : toServiceRef(services, log.fromServiceId),
      toService: log.toServiceId === null ? null : toServiceRef(services, log.toServiceId),
      reason: log.reason,
      createdAt: log.createdAt.toISOString(),
    }))
  }

  // 確認／不受理／取消／完成。鎖時段再鎖預約，檢查版本與狀態機；終態不能再轉換，名額只釋放一次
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
      const before = await tx.appointment.findUnique({ where: { id }, select: { slotId: true } })
      if (before === null) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      await lockRowForUpdate(tx, 'appointment_slots', before.slotId)
      if (!(await lockRowForUpdate(tx, 'appointments', id))) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      const current = await tx.appointment.findUniqueOrThrow({ where: { id }, include: appointmentWithSlot })
      if (current.version !== dto.expectedVersion || current.slotId !== before.slotId) throw new AppError('EDIT_CONFLICT')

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

  // 改期：鎖新服務（FOR SHARE）→ 新舊時段（依 id，同一時段只鎖一次）→ 預約；任何檢查失敗時整筆不變
  async reschedule(
    id: string,
    dto: RescheduleAppointmentDto,
    actorId: string,
    now: Date = new Date(),
  ): Promise<AppointmentDetailDto> {
    const serviceId = dto.serviceId.toLowerCase()
    const slotId = dto.slotId.toLowerCase()
    return runInTransactionWithRetry(this.prisma, async (tx) => {
      const before = await tx.appointment.findUnique({ where: { id }, select: { slotId: true } })
      if (before === null) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      const lockedServices = await lockBookingServicesForShare(tx, [serviceId])
      await lockRowsForUpdate(tx, 'appointment_slots', [before.slotId, slotId])
      if (!(await lockRowForUpdate(tx, 'appointments', id))) throw new AppError('NOT_FOUND', NOT_FOUND_MESSAGE)
      const current = await tx.appointment.findUniqueOrThrow({ where: { id }, include: appointmentWithSlot })
      if (current.version !== dto.expectedVersion || current.slotId !== before.slotId) throw new AppError('EDIT_CONFLICT')
      if (!isActiveStatus(current.status)) {
        throw new AppError('INVALID_TRANSITION', '只有待確認或已確認的預約可以改期')
      }
      const sameSlot = slotId === current.slotId
      const sameService = serviceId === current.serviceId
      if (sameSlot && sameService) throw AppError.validation({ slotId: ['新的安排與目前相同'] })

      if (lockedServices.length === 0) throw AppError.validation({ serviceId: ['找不到此服務'] })
      // 換成其他服務時，該服務必須仍開放預約；維持原服務時允許（下架或暫停的服務，宮方仍可人工處理既有預約）
      if (!sameService) {
        const service = await loadServiceSummary(tx, serviceId)
        if (service === undefined || !isServiceBookable(service)) throw new AppError('SERVICE_UNAVAILABLE')
      }

      const target = await tx.appointmentSlot.findUnique({
        where: { id: slotId },
        select: {
          startsAt: true,
          capacity: true,
          isOpen: true,
          slotServices: { where: { serviceId }, select: { serviceId: true } },
        },
      })
      if (target === null) throw new AppError('NOT_FOUND', '找不到指定的時段')
      if (target.slotServices.length === 0) throw new AppError('SLOT_CLOSED', '新時段不提供所選服務，請重新選擇')
      if (!sameSlot) {
        if (!target.isOpen) throw new AppError('SLOT_CLOSED', '新時段已關閉，請重新選擇')
        if (target.startsAt.getTime() <= now.getTime()) throw new AppError('SLOT_CLOSED', '新時段已開始，請重新選擇')
      }
      // 同一時段只換服務時，扣除這筆原本的占用
      const active = await countActiveAppointments(tx, slotId, id)
      if (active >= target.capacity) throw new AppError('SLOT_FULL', '新時段名額已滿，原預約保持不變')

      await tx.appointment.update({
        where: { id },
        data: { slotId, serviceId, status: 'PENDING', version: { increment: 1 } },
      })
      await tx.appointmentLog.create({
        data: {
          appointmentId: id,
          action: 'RESCHEDULED',
          actorId,
          fromStatus: current.status,
          toStatus: 'PENDING',
          fromSlotId: current.slotId,
          toSlotId: slotId,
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
      const current = await tx.appointment.findUniqueOrThrow({ where: { id }, select: { version: true, internalNote: true } })
      if (current.version !== dto.expectedVersion) throw new AppError('EDIT_CONFLICT')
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

  // 主管匯出：與列表相同篩選；audit 只記篩選範圍與筆數，不含個資或關鍵字內容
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
        const clock = toSlotClock(row.slot.startsAt, row.slot.endsAt)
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

async function serviceMap(client: DbClient): Promise<Map<string, BookingServiceSummary>> {
  const summaries = await loadServiceSummaries(client)
  return new Map(summaries.map((summary) => [summary.id, summary]))
}
