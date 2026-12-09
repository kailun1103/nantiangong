import { Injectable } from '@nestjs/common'
import { AppointmentStatus } from '../../generated/prisma/enums'
import { AppError } from '../../common/errors/app-error'
import { isUniqueViolation } from '../../database/database-errors'
import { lockRowForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransactionWithRetry, type TransactionClient } from '../../database/transactions'
import {
  countActiveAppointments,
  isRecord,
  isServiceBookable,
  isWithinBookingWindow,
  loadServiceSummary,
  lockBookingServicesForShare,
  readBookingWindow,
} from '../booking-services/booking-rules'
import { toSlotClock } from '../slots/slot-time'
import type { AppointmentReceiptDto, CreateAppointmentDto } from './dto/appointment.dto'
import { normalizePhone } from './phone'
import { generateAppointmentReference } from './reference'
import {
  computeRequestHash,
  type NormalizedAppointmentRequest,
  normalizeOptionalText,
  normalizeRequestText,
} from './request-hash'

const IDEMPOTENCY_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// 申請編號撞號時重新產生的次數上限（機率極低）
const REFERENCE_ATTEMPTS = 3

// 寫進 create_receipt 的回執（type alias 才能直接當 Prisma JSON 寫入）
type StoredReceipt = {
  reference: string
  status: AppointmentStatus
  serviceName: string
  date: string
  startTime: string
  endTime: string
  startsAt: string
  endsAt: string
}

interface IdempotencyRecord {
  requestHash: string
  createReceipt: unknown
}

interface CreateContext {
  idempotencyKey: string
  requestHash: string
  request: NormalizedAppointmentRequest
  reference: string
  now: Date
}

@Injectable()
export class AppointmentsService {
  constructor(private readonly prisma: PrismaService) {}

  // 公開申請（implementation-plan §7.3、§7.4）
  async createPublic(
    dto: CreateAppointmentDto,
    idempotencyKeyHeader: string | undefined,
    now: Date = new Date(),
  ): Promise<AppointmentReceiptDto> {
    const idempotencyKey = parseIdempotencyKey(idempotencyKeyHeader)
    const request = normalizeCreateRequest(dto)
    const requestHash = computeRequestHash(request)

    const existing = await this.findByKey(idempotencyKey)
    if (existing !== null) return resolveReplay(existing, requestHash)

    for (let attempt = 1; ; attempt += 1) {
      const context: CreateContext = {
        idempotencyKey,
        requestHash,
        request,
        reference: generateAppointmentReference(now),
        now,
      }
      try {
        return await runInTransactionWithRetry(this.prisma, (tx) => this.createInTransaction(tx, context))
      } catch (error) {
        if (!isUniqueViolation(error)) throw error
        // 同 key 併發：在交易外讀回已建立的那筆並比較 hash，正常重試不會被誤判為額滿
        const raced = await this.findByKey(idempotencyKey)
        if (raced !== null) return resolveReplay(raced, requestHash)
        // 否則是申請編號撞號，換一個編號重試
        if (attempt >= REFERENCE_ATTEMPTS) throw error
      }
    }
  }

  private findByKey(idempotencyKey: string): Promise<IdempotencyRecord | null> {
    return this.prisma.appointment.findUnique({
      where: { idempotencyKey },
      select: { requestHash: true, createReceipt: true },
    })
  }

  // 鎖定順序：booking_services（FOR SHARE）→ appointment_slots（FOR UPDATE）；鎖內重新檢查所有條件
  private async createInTransaction(tx: TransactionClient, context: CreateContext): Promise<AppointmentReceiptDto> {
    const { request, now } = context
    const lockedServices = await lockBookingServicesForShare(tx, [request.serviceId])
    const slotExists = await lockRowForUpdate(tx, 'appointment_slots', request.slotId)

    const replay = await tx.appointment.findUnique({
      where: { idempotencyKey: context.idempotencyKey },
      select: { requestHash: true, createReceipt: true },
    })
    if (replay !== null) return resolveReplay(replay, context.requestHash)

    if (lockedServices.length === 0) throw new AppError('SERVICE_UNAVAILABLE')
    const service = await loadServiceSummary(tx, request.serviceId)
    if (service === undefined || !isServiceBookable(service)) throw new AppError('SERVICE_UNAVAILABLE')

    if (!slotExists) throw new AppError('SLOT_CLOSED', '此時段不存在或已不開放申請，請重新選擇')
    const slot = await tx.appointmentSlot.findUniqueOrThrow({
      where: { id: request.slotId },
      select: {
        startsAt: true,
        endsAt: true,
        capacity: true,
        isOpen: true,
        slotServices: { where: { serviceId: request.serviceId }, select: { serviceId: true } },
      },
    })
    if (slot.slotServices.length === 0) throw new AppError('SLOT_CLOSED', '此時段不提供所選服務，請重新選擇')
    if (!slot.isOpen) throw new AppError('SLOT_CLOSED')
    const window = await readBookingWindow(tx, now)
    if (!isWithinBookingWindow(slot.startsAt, window, now)) {
      throw new AppError('SLOT_CLOSED', '此時段不在開放申請的日期範圍內，請重新選擇')
    }
    const active = await countActiveAppointments(tx, request.slotId)
    if (active >= slot.capacity) throw new AppError('SLOT_FULL')

    const receipt: StoredReceipt = {
      reference: context.reference,
      status: AppointmentStatus.PENDING,
      serviceName: service.name,
      ...toSlotClock(slot.startsAt, slot.endsAt),
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
    }
    const appointment = await tx.appointment.create({
      data: {
        reference: context.reference,
        serviceId: request.serviceId,
        slotId: request.slotId,
        participantName: request.participantName,
        phoneNormalized: request.phone,
        lineId: request.lineId,
        note: request.note,
        status: AppointmentStatus.PENDING,
        serviceCodeSnapshot: service.code,
        serviceNameSnapshot: service.name,
        slotStartsAtSnapshot: slot.startsAt,
        slotEndsAtSnapshot: slot.endsAt,
        idempotencyKey: context.idempotencyKey,
        requestHash: context.requestHash,
        createReceipt: receipt,
      },
      select: { id: true },
    })
    await tx.appointmentLog.create({
      data: {
        appointmentId: appointment.id,
        action: 'CREATED',
        actorId: null,
        toStatus: AppointmentStatus.PENDING,
        toSlotId: request.slotId,
        toServiceId: request.serviceId,
      },
    })
    return receipt
  }
}

// ---- 輔助函式 ----

function parseIdempotencyKey(value: string | undefined): string {
  const key = value?.trim()
  if (key === undefined || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    throw new AppError('BAD_REQUEST', '缺少或格式錯誤的 Idempotency-Key（需為 UUID）')
  }
  return key.toLowerCase()
}

export function normalizeCreateRequest(dto: CreateAppointmentDto): NormalizedAppointmentRequest {
  const participantName = normalizeRequestText(dto.participantName)
  if (participantName === '') throw AppError.validation({ participantName: ['請輸入姓名'] })
  const phone = normalizePhone(dto.phone)
  if (phone === undefined) {
    throw AppError.validation({ phone: ['請輸入有效的電話號碼，例如 0912-345-678 或 02-2345-6789'] })
  }
  return {
    serviceId: dto.serviceId.toLowerCase(),
    slotId: dto.slotId.toLowerCase(),
    participantName,
    phone,
    lineId: normalizeOptionalText(dto.lineId),
    note: normalizeOptionalText(dto.note),
  }
}

// 相同 key：hash 相同回原回執（不再扣名額），不同則 409
function resolveReplay(record: IdempotencyRecord, requestHash: string): AppointmentReceiptDto {
  if (record.requestHash !== requestHash) throw new AppError('IDEMPOTENCY_CONFLICT')
  const receipt = parseStoredReceipt(record.createReceipt)
  if (receipt === undefined) throw new AppError('INTERNAL_ERROR', { cause: new Error('create_receipt 格式不正確') })
  return receipt
}

const RECEIPT_STRING_KEYS = ['reference', 'serviceName', 'date', 'startTime', 'endTime', 'startsAt', 'endsAt'] as const

export function parseStoredReceipt(value: unknown): StoredReceipt | undefined {
  if (!isRecord(value)) return undefined
  const status = value.status
  const statusValue = Object.values(AppointmentStatus).find((candidate) => candidate === status)
  if (statusValue === undefined) return undefined
  const strings: Partial<Record<(typeof RECEIPT_STRING_KEYS)[number], string>> = {}
  for (const key of RECEIPT_STRING_KEYS) {
    const field = value[key]
    if (typeof field !== 'string') return undefined
    strings[key] = field
  }
  const { reference, serviceName, date, startTime, endTime, startsAt, endsAt } = strings
  if (
    reference === undefined ||
    serviceName === undefined ||
    date === undefined ||
    startTime === undefined ||
    endTime === undefined ||
    startsAt === undefined ||
    endsAt === undefined
  ) {
    return undefined
  }
  return { reference, status: statusValue, serviceName, date, startTime, endTime, startsAt, endsAt }
}
