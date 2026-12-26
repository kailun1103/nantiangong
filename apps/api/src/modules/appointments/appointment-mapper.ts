import type { Prisma } from '../../generated/prisma/client'
import type { AppointmentStatus } from '../../generated/prisma/enums'
import { AppError } from '../../common/errors/app-error'
import { taipeiStartOfDay, addDays } from '../../common/time/taipei-time'
import { type BookingServiceSummary, isActiveStatus } from '../booking-services/booking-rules'
import { toSlotClock } from '../slots/slot-time'
import { normalizePhoneDigits } from './phone'
import type {
  AppointmentDetailDto,
  AppointmentFilterQueryDto,
  AppointmentListItemDto,
  AppointmentServiceRefDto,
  AppointmentSlotRefDto,
  TargetStatus,
} from './dto/appointment.dto'

// 待確認超過此時間顯示提醒（不自動失效）
export const OVERDUE_MS = 24 * 60 * 60 * 1000

// 第一個與最後一個時段，以及占用的時段數；預約時間為 slot.startsAt ～ endSlot.endsAt
export const appointmentWithSlot = {
  slot: { select: { id: true, startsAt: true, endsAt: true } },
  endSlot: { select: { id: true, startsAt: true, endsAt: true } },
  _count: { select: { slotHolds: true } },
} satisfies Prisma.AppointmentInclude

export type AppointmentWithSlot = Prisma.AppointmentGetPayload<{ include: typeof appointmentWithSlot }>

export function toSlotRef(slot: { id: string; startsAt: Date; endsAt: Date }): AppointmentSlotRefDto {
  return {
    id: slot.id,
    ...toSlotClock(slot.startsAt, slot.endsAt),
    startsAt: slot.startsAt.toISOString(),
    endsAt: slot.endsAt.toISOString(),
  }
}

export function toServiceRef(services: ReadonlyMap<string, BookingServiceSummary>, id: string): AppointmentServiceRefDto {
  const service = services.get(id)
  return { id, code: service?.code ?? '', name: service?.name ?? '' }
}

export function isWaitingOverdue(
  appointment: { status: AppointmentStatus; createdAt: Date; personalDataErasedAt: Date | null },
  now: Date,
): boolean {
  return appointment.personalDataErasedAt === null && appointment.status === 'PENDING' && now.getTime() - appointment.createdAt.getTime() >= OVERDUE_MS
}

// 狀態機（implementation-plan §7.2）；完成只能對已開始的時段操作
export function allowedTargetStatuses(status: AppointmentStatus, slotStartsAt: Date, now: Date): TargetStatus[] {
  switch (status) {
    case 'PENDING':
      return ['CONFIRMED', 'REJECTED', 'CANCELLED']
    case 'CONFIRMED':
      return slotStartsAt.getTime() <= now.getTime() ? ['COMPLETED', 'CANCELLED'] : ['CANCELLED']
    default:
      return []
  }
}

export function toListItem(
  appointment: AppointmentWithSlot,
  services: ReadonlyMap<string, BookingServiceSummary>,
  now: Date,
): AppointmentListItemDto {
  return {
    id: appointment.id,
    reference: appointment.reference,
    participantName: appointment.participantName,
    phone: appointment.phoneNormalized,
    status: appointment.status,
    service: toServiceRef(services, appointment.serviceId),
    slot: toSlotRef(appointment.slot),
    endSlot: toSlotRef(appointment.endSlot),
    slotCount: Math.max(1, appointment._count.slotHolds),
    serviceNameSnapshot: appointment.serviceNameSnapshot,
    waitingOverdue: isWaitingOverdue(appointment, now),
    erasedAt: appointment.personalDataErasedAt?.toISOString() ?? null,
    version: appointment.version,
    createdAt: appointment.createdAt.toISOString(),
    updatedAt: appointment.updatedAt.toISOString(),
  }
}

export function toDetail(
  appointment: AppointmentWithSlot,
  services: ReadonlyMap<string, BookingServiceSummary>,
  now: Date,
): AppointmentDetailDto {
  return {
    ...toListItem(appointment, services, now),
    lineId: appointment.lineId,
    note: appointment.note,
    internalNote: appointment.internalNote,
    snapshot: {
      serviceCode: appointment.serviceCodeSnapshot,
      serviceName: appointment.serviceNameSnapshot,
      ...toSlotClock(appointment.slotStartsAtSnapshot, appointment.slotEndsAtSnapshot),
      startsAt: appointment.slotStartsAtSnapshot.toISOString(),
      endsAt: appointment.slotEndsAtSnapshot.toISOString(),
    },
    // 個資已刪除的預約只供統計，不能再處理
    allowedStatuses:
      appointment.personalDataErasedAt === null ? allowedTargetStatuses(appointment.status, appointment.slot.startsAt, now) : [],
    canReschedule: appointment.personalDataErasedAt === null && isActiveStatus(appointment.status),
  }
}

// ---- 列表篩選與排序（列表、匯出共用） ----

export function buildAppointmentWhere(query: AppointmentFilterQueryDto, now: Date): Prisma.AppointmentWhereInput {
  if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
    throw AppError.validation({ to: ['結束日期不可早於開始日期'] })
  }
  const conditions: Prisma.AppointmentWhereInput[] = []
  if (query.from !== undefined || query.to !== undefined) {
    conditions.push({
      slot: {
        startsAt: {
          ...(query.from === undefined ? {} : { gte: taipeiStartOfDay(query.from) }),
          ...(query.to === undefined ? {} : { lt: taipeiStartOfDay(addDays(query.to, 1)) }),
        },
      },
    })
  }
  if (query.status !== undefined) conditions.push({ status: query.status })
  if (query.serviceId !== undefined) conditions.push({ serviceId: query.serviceId.toLowerCase() })
  if (query.overdue === true) {
    conditions.push({ status: 'PENDING', personalDataErasedAt: null, createdAt: { lte: new Date(now.getTime() - OVERDUE_MS) } })
  }
  const keyword = query.q?.trim()
  if (keyword !== undefined && keyword !== '') {
    const phoneDigits = normalizePhoneDigits(keyword)
    conditions.push({
      OR: [
        { participantName: { contains: keyword, mode: 'insensitive' } },
        { reference: { contains: keyword, mode: 'insensitive' } },
        ...(phoneDigits.length >= 3 ? [{ phoneNormalized: { contains: phoneDigits } }] : []),
      ],
    })
  }
  return conditions.length === 0 ? {} : { AND: conditions }
}

export function buildAppointmentOrderBy(query: AppointmentFilterQueryDto): Prisma.AppointmentOrderByWithRelationInput[] {
  const order = query.order ?? 'asc'
  switch (query.sort ?? 'startsAt') {
    case 'createdAt':
      return [{ createdAt: order }, { id: 'asc' }]
    case 'updatedAt':
      return [{ updatedAt: order }, { id: 'asc' }]
    default:
      return [{ slot: { startsAt: order } }, { createdAt: 'asc' }, { id: 'asc' }]
  }
}
