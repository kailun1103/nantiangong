import { Injectable } from '@nestjs/common'
import { AppointmentStatus } from '../../generated/prisma/enums'
import { AppError } from '../../common/errors/app-error'
import { isUniqueViolation } from '../../database/database-errors'
import { lockRowsForUpdate } from '../../database/locking'
import { PrismaService } from '../../database/prisma.service'
import { runInTransactionWithRetry, type TransactionClient } from '../../database/transactions'
import {
  countActiveAppointments,
  findSlotRunIds,
  isRecord,
  isServiceBookable,
  isWithinBookingWindow,
  loadServiceSummary,
  loadSlotRun,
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

// 連續多個時段的申請，與單一時段不同的錯誤訊息（單一時段沿用原本的訊息）
const RUN_MESSAGES = {
  incomplete: '從所選時段開始沒有足夠的連續時段，請減少時數或重新選擇',
  service: '所選時間中有時段不提供此服務，請減少時數或重新選擇',
  closed: '所選時間中有時段已暫停受理，請減少時數或重新選擇',
  window: '所選時間超出開放申請的日期範圍，請減少時數或重新選擇',
  full: '所選時間中有時段已額滿，請減少時數或重新選擇',
} as const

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

  // 鎖定順序：booking_services（FOR SHARE）→ appointment_slots（FOR UPDATE，依 id）；鎖內重新檢查所有條件。
  // 服務在鎖內先檢查（含是否允許多個時段），通過後才找出並鎖定時段，避免不合規的請求鎖住一長串時段。
  // 連續多個時段時，每個時段都要接受此服務、開放、在窗口內且有名額，任一不符整筆不建立
  private async createInTransaction(tx: TransactionClient, context: CreateContext): Promise<AppointmentReceiptDto> {
    const { request, now } = context
    const multi = request.slotCount > 1
    const lockedServices = await lockBookingServicesForShare(tx, [request.serviceId])

    const replay = await tx.appointment.findUnique({
      where: { idempotencyKey: context.idempotencyKey },
      select: { requestHash: true, createReceipt: true },
    })
    if (replay !== null) return resolveReplay(replay, context.requestHash)

    if (lockedServices.length === 0) throw new AppError('SERVICE_UNAVAILABLE')
    const service = await loadServiceSummary(tx, request.serviceId)
    if (service === undefined || !isServiceBookable(service)) throw new AppError('SERVICE_UNAVAILABLE')
    if (multi && !service.allowMultiSlot) throw AppError.validation({ slotCount: ['此服務一次只能預約一個時段'] })

    const runIds = await findSlotRunIds(tx, request.slotId, request.slotCount)
    await lockRowsForUpdate(tx, 'appointment_slots', runIds)
    const run = await loadSlotRun(tx, runIds, request.slotId, request.serviceId)
    const first = run[0]
    const last = run.at(-1)
    if (first === undefined || last === undefined) throw new AppError('SLOT_CLOSED', '此時段不存在或已不開放申請，請重新選擇')
    if (run.length < request.slotCount) throw new AppError('SLOT_CLOSED', RUN_MESSAGES.incomplete)
    const window = await readBookingWindow(tx, now)
    for (const slot of run) {
      if (!slot.acceptsService) {
        throw new AppError('SLOT_CLOSED', multi ? RUN_MESSAGES.service : '此時段不提供所選服務，請重新選擇')
      }
      if (!slot.isOpen) throw multi ? new AppError('SLOT_CLOSED', RUN_MESSAGES.closed) : new AppError('SLOT_CLOSED')
      if (!isWithinBookingWindow(slot.startsAt, window, now)) {
        throw new AppError('SLOT_CLOSED', multi ? RUN_MESSAGES.window : '此時段不在開放申請的日期範圍內，請重新選擇')
      }
      const active = await countActiveAppointments(tx, slot.id)
      if (active >= slot.capacity) throw multi ? new AppError('SLOT_FULL', RUN_MESSAGES.full) : new AppError('SLOT_FULL')
    }

    const receipt: StoredReceipt = {
      reference: context.reference,
      status: AppointmentStatus.PENDING,
      serviceName: service.name,
      ...toSlotClock(first.startsAt, last.endsAt),
      startsAt: first.startsAt.toISOString(),
      endsAt: last.endsAt.toISOString(),
    }
    const appointment = await tx.appointment.create({
      data: {
        reference: context.reference,
        serviceId: request.serviceId,
        slotId: first.id,
        endSlotId: last.id,
        participantName: request.participantName,
        phoneNormalized: request.phone,
        lineId: request.lineId,
        note: request.note,
        status: AppointmentStatus.PENDING,
        serviceCodeSnapshot: service.code,
        serviceNameSnapshot: service.name,
        slotStartsAtSnapshot: first.startsAt,
        slotEndsAtSnapshot: last.endsAt,
        idempotencyKey: context.idempotencyKey,
        requestHash: context.requestHash,
        createReceipt: receipt,
        slotHolds: { create: run.map((slot) => ({ slotId: slot.id })) },
      },
      select: { id: true },
    })
    await tx.appointmentLog.create({
      data: {
        appointmentId: appointment.id,
        action: 'CREATED',
        actorId: null,
        toStatus: AppointmentStatus.PENDING,
        toSlotId: first.id,
        toEndSlotId: last.id,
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
    slotCount: dto.slotCount ?? 1,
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
