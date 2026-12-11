import { randomUUID } from 'node:crypto'
import type { Response } from 'supertest'
import { addDays, taipeiToday, type DateString } from '../../src/common/time/taipei-time'
import type { PrismaService } from '../../src/database/prisma.service'
import type { Prisma } from '../../src/generated/prisma/client'
import type { AppointmentStatus } from '../../src/generated/prisma/enums'
import { taipeiInstant } from '../../src/modules/slots/slot-time'
import type { TestApp } from '../helpers'

// 預約整合測試 fixture：服務與內容直接以 Prisma 建立（內容模組平行開發中，不經其 API）

export interface ServiceFixture {
  id: string
  code: string
  name: string
  contentEntryId: string
}

export interface CreateServiceOptions {
  code?: string
  name?: string
  published?: boolean
  archived?: boolean
  bookingEnabled?: boolean
  specialDateOnly?: boolean
  allowMultiSlot?: boolean
}

export async function createService(prisma: PrismaService, options: CreateServiceOptions = {}): Promise<ServiceFixture> {
  const code = options.code ?? `svc-${randomUUID().slice(0, 8)}`
  const name = options.name ?? `測試服務 ${code}`
  const entry = await prisma.contentEntry.create({
    data: {
      kind: 'SERVICE',
      slug: code,
      draftPayload: { name },
      archivedAt: options.archived === true ? new Date() : null,
    },
  })
  if (options.published ?? true) await publishEntry(prisma, entry.id, { name })
  const service = await prisma.bookingService.create({
    data: {
      code,
      contentEntryId: entry.id,
      bookingEnabled: options.bookingEnabled ?? true,
      specialDateOnly: options.specialDateOnly ?? false,
      allowMultiSlot: options.allowMultiSlot ?? false,
    },
  })
  return { id: service.id, code, name, contentEntryId: entry.id }
}

// 建立新版本並設為公開版本
export async function publishEntry(prisma: PrismaService, entryId: string, payload: Prisma.InputJsonObject): Promise<void> {
  const count = await prisma.contentRevision.count({ where: { entryId } })
  const revision = await prisma.contentRevision.create({
    data: { entryId, revisionNo: count + 1, payload },
  })
  await prisma.contentEntry.update({ where: { id: entryId }, data: { publishedRevisionId: revision.id } })
}

export async function unpublishEntry(prisma: PrismaService, entryId: string): Promise<void> {
  await prisma.contentEntry.update({ where: { id: entryId }, data: { publishedRevisionId: null } })
}

// 已發布的網站設定（預約窗口）
export async function publishSiteSettings(
  prisma: PrismaService,
  bookingWindow: { startOffsetDays: number; days: number },
): Promise<void> {
  const entry = await prisma.contentEntry.create({
    data: { kind: 'SITE_SETTINGS', key: 'site', draftPayload: { bookingWindow } },
  })
  await publishEntry(prisma, entry.id, { bookingWindow })
}

export interface SlotFixtureOptions {
  date?: DateString
  startTime?: string
  endTime?: string
  startsAt?: Date
  endsAt?: Date
  capacity?: number
  isOpen?: boolean
  serviceIds: string[]
}

export async function createSlot(prisma: PrismaService, options: SlotFixtureOptions): Promise<string> {
  const date = options.date ?? futureDate(3)
  const startsAt = options.startsAt ?? taipeiInstant(date, options.startTime ?? '09:00')
  const endsAt = options.endsAt ?? taipeiInstant(date, options.endTime ?? '10:00')
  const slot = await prisma.appointmentSlot.create({
    data: {
      startsAt,
      endsAt,
      capacity: options.capacity ?? 1,
      isOpen: options.isOpen ?? true,
      slotServices: { create: options.serviceIds.map((serviceId) => ({ serviceId })) },
    },
  })
  return slot.id
}

// 台北今天往後 n 天
export function futureDate(days: number): DateString {
  return addDays(taipeiToday(), days)
}

export interface AppointmentFixtureOptions {
  serviceId: string
  slotId: string
  status?: AppointmentStatus
  createdAt?: Date
  participantName?: string
  phone?: string
}

// 直接寫入一筆預約（例如建立超過 24 小時的待確認預約）
export async function insertAppointment(prisma: PrismaService, options: AppointmentFixtureOptions): Promise<string> {
  const slot = await prisma.appointmentSlot.findUniqueOrThrow({ where: { id: options.slotId } })
  const service = await prisma.bookingService.findUniqueOrThrow({ where: { id: options.serviceId } })
  const reference = `NTTEST-${randomUUID().slice(0, 8).toUpperCase()}`
  const appointment = await prisma.appointment.create({
    data: {
      reference,
      serviceId: options.serviceId,
      slotId: options.slotId,
      endSlotId: options.slotId,
      participantName: options.participantName ?? '測試民眾',
      phoneNormalized: options.phone ?? '0912345678',
      status: options.status ?? 'PENDING',
      serviceCodeSnapshot: service.code,
      serviceNameSnapshot: service.code,
      slotStartsAtSnapshot: slot.startsAt,
      slotEndsAtSnapshot: slot.endsAt,
      idempotencyKey: randomUUID(),
      requestHash: 'fixture',
      createReceipt: { reference },
      slotHolds: { create: { slotId: options.slotId } },
      ...(options.createdAt === undefined ? {} : { createdAt: options.createdAt }),
    },
  })
  await prisma.appointmentLog.create({
    data: {
      appointmentId: appointment.id,
      action: 'CREATED',
      toStatus: appointment.status,
      toSlotId: options.slotId,
      toEndSlotId: options.slotId,
      toServiceId: options.serviceId,
    },
  })
  return appointment.id
}

export interface ApplicationBody {
  serviceId: string
  slotId: string
  slotCount?: number
  participantName?: string
  phone?: string
  lineId?: string | null
  note?: string | null
}

// 民眾送出申請（公開端點：不帶 Cookie，但要同源 Origin）
export function apply(t: TestApp, body: ApplicationBody, key: string = randomUUID()): Promise<Response> {
  return t
    .http()
    .post('/api/v1/appointments')
    .set('Origin', t.config.http.appOrigin)
    .set('Idempotency-Key', key)
    .send({ participantName: '王小明', phone: '0912-345-678', ...body })
}

// 占用此時段的有效預約數（多時段預約在每個時段各算一筆）
export async function activeCount(prisma: PrismaService, slotId: string): Promise<number> {
  return prisma.appointmentSlotHold.count({ where: { slotId, appointment: { status: { in: ['PENDING', 'CONFIRMED'] } } } })
}

// 物件的鍵（排序後），用來斷言回應只含允許的欄位
export function keysOf(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).sort() : []
}
