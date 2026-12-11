import { randomUUID } from 'node:crypto'
import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { DateString } from '../../src/common/time/taipei-time'
import {
  createAdminUser,
  createTestApp,
  errorCode,
  loginAs,
  readPath,
  readString,
  resetDatabase,
  type TestApp,
} from '../helpers'
import { activeCount, apply, createService, createSlot, futureDate, insertAppointment, type ServiceFixture } from './fixtures'

// 一筆預約連續占用多個時段（例如以一小時為單位、可約多個小時）
describe('連續多個時段的預約', () => {
  let t: TestApp
  let admin: TestAgent
  let supervisor: TestAgent

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    admin = (await loginAs(t, await createAdminUser(t.prisma, { role: 'ADMIN' }))).agent
    supervisor = (await loginAs(t, await createAdminUser(t.prisma, { role: 'SUPERVISOR' }))).agent
  })

  // 一天的整點時段：09–12 連續，12–13 空檔，13–15 連續
  async function hourlySlots(
    service: ServiceFixture,
    options: { date?: DateString; capacity?: number } = {},
  ): Promise<Record<'h09' | 'h10' | 'h11' | 'h13' | 'h14', string>> {
    const date = options.date ?? futureDate(3)
    const make = (start: number) =>
      createSlot(t.prisma, {
        serviceIds: [service.id],
        date,
        startTime: `${String(start).padStart(2, '0')}:00`,
        endTime: `${String(start + 1).padStart(2, '0')}:00`,
        capacity: options.capacity ?? 1,
      })
    return { h09: await make(9), h10: await make(10), h11: await make(11), h13: await make(13), h14: await make(14) }
  }

  async function applyOk(serviceId: string, slotId: string, slotCount: number, participantName = '王小明'): Promise<string> {
    const response = await apply(t, { serviceId, slotId, slotCount, participantName })
    expect(response.status).toBe(201)
    const reference = readString(response.body, 'data', 'reference')
    const row = await t.prisma.appointment.findUniqueOrThrow({ where: { reference } })
    return row.id
  }

  async function publicSlotStatus(serviceId: string): Promise<Map<string, unknown>> {
    const response = await t.http().get('/api/v1/slots').query({ serviceId }).expect(200)
    const slots = readPath(response.body, 'data', 'slots')
    expect(Array.isArray(slots)).toBe(true)
    return new Map((slots as Array<{ id: string; status: string }>).map((slot) => [slot.id, slot.status]))
  }

  async function heldSlotIds(appointmentId: string): Promise<string[]> {
    const holds = await t.prisma.appointmentSlotHold.findMany({ where: { appointmentId } })
    return holds.map((hold) => hold.slotId).sort()
  }

  function reschedule(id: string, body: Record<string, unknown>) {
    return admin.patch(`/api/v1/admin/appointments/${id}/reschedule`).send({ reason: '民眾改時間', ...body })
  }

  it('M01：可連續預約的服務一次占三個時段，回執為整段時間，每個時段都扣名額', async () => {
    const service = await createService(t.prisma, { allowMultiSlot: true })
    const slots = await hourlySlots(service)

    const response = await apply(t, { serviceId: service.id, slotId: slots.h09, slotCount: 3 })
    expect(response.status).toBe(201)
    expect(readPath(response.body, 'data')).toMatchObject({ startTime: '09:00', endTime: '12:00', status: 'PENDING' })

    const appointment = await t.prisma.appointment.findFirstOrThrow({ include: { endSlot: true } })
    expect(appointment.slotId).toBe(slots.h09)
    expect(appointment.endSlotId).toBe(slots.h11)
    expect(appointment.slotEndsAtSnapshot.getTime()).toBe(appointment.endSlot.endsAt.getTime())
    expect(await heldSlotIds(appointment.id)).toEqual([slots.h09, slots.h10, slots.h11].sort())
    for (const slotId of [slots.h09, slots.h10, slots.h11]) expect(await activeCount(t.prisma, slotId)).toBe(1)
    expect(await activeCount(t.prisma, slots.h13)).toBe(0)

    const status = await publicSlotStatus(service.id)
    expect([status.get(slots.h09), status.get(slots.h10), status.get(slots.h11), status.get(slots.h13)]).toEqual([
      'FULL',
      'FULL',
      'FULL',
      'AVAILABLE',
    ])

    // 中間時段已被占用：從中間開始的單一時段申請額滿
    const middle = await apply(t, { serviceId: service.id, slotId: slots.h10, participantName: '第二位' })
    expect(errorCode(middle.body)).toBe('SLOT_FULL')

    const log = await t.prisma.appointmentLog.findFirstOrThrow({ where: { appointmentId: appointment.id } })
    expect(log).toMatchObject({ action: 'CREATED', toSlotId: slots.h09, toEndSlotId: slots.h11 })
  })

  it('M02：後面不相接、不接受此服務、暫停受理、超出窗口或任一時段額滿時整筆不建立', async () => {
    const service = await createService(t.prisma, { allowMultiSlot: true })
    const other = await createService(t.prisma)
    const slots = await hourlySlots(service)

    // 11:00 之後是空檔
    const gap = await apply(t, { serviceId: service.id, slotId: slots.h11, slotCount: 2 })
    expect(gap.status).toBe(409)
    expect(errorCode(gap.body)).toBe('SLOT_CLOSED')
    expect(readString(gap.body, 'error', 'message')).toContain('連續時段')

    // 後面沒有那麼多時段
    const tooLong = await apply(t, { serviceId: service.id, slotId: slots.h13, slotCount: 3 })
    expect(errorCode(tooLong.body)).toBe('SLOT_CLOSED')

    // 中間的時段只接受其他服務
    const date = futureDate(4)
    const a = await createSlot(t.prisma, { serviceIds: [service.id], date, startTime: '09:00', endTime: '10:00' })
    await createSlot(t.prisma, { serviceIds: [other.id], date, startTime: '10:00', endTime: '11:00' })
    const wrongService = await apply(t, { serviceId: service.id, slotId: a, slotCount: 2 })
    expect(errorCode(wrongService.body)).toBe('SLOT_CLOSED')
    expect(readString(wrongService.body, 'error', 'message')).toContain('不提供此服務')

    // 中間的時段暫停受理
    const date2 = futureDate(5)
    const b = await createSlot(t.prisma, { serviceIds: [service.id], date: date2, startTime: '09:00', endTime: '10:00' })
    await createSlot(t.prisma, { serviceIds: [service.id], date: date2, startTime: '10:00', endTime: '11:00', isOpen: false })
    const closed = await apply(t, { serviceId: service.id, slotId: b, slotCount: 2 })
    expect(errorCode(closed.body)).toBe('SLOT_CLOSED')
    expect(readString(closed.body, 'error', 'message')).toContain('暫停受理')

    // 跨過午夜：即使時間緊接，連續的時段也限同一天
    const late = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(6), startTime: '23:00', endTime: '24:00' })
    await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(7), startTime: '00:00', endTime: '01:00' })
    const overnight = await apply(t, { serviceId: service.id, slotId: late, slotCount: 2 })
    expect(errorCode(overnight.body)).toBe('SLOT_CLOSED')
    expect(readString(overnight.body, 'error', 'message')).toContain('連續時段')
    expect((await apply(t, { serviceId: service.id, slotId: late, slotCount: 1 })).status).toBe(201)

    // 中間的時段已有人預約
    await insertAppointment(t.prisma, { serviceId: service.id, slotId: slots.h10 })
    const full = await apply(t, { serviceId: service.id, slotId: slots.h09, slotCount: 2 })
    expect(errorCode(full.body)).toBe('SLOT_FULL')

    expect(await t.prisma.appointment.count()).toBe(2)
    expect(await activeCount(t.prisma, slots.h09)).toBe(0)
  })

  it('M03：服務未開啟連續預約時 slotCount 大於 1 被拒；時段數超出範圍為欄位錯誤', async () => {
    const service = await createService(t.prisma)
    const slots = await hourlySlots(service)

    const rejected = await apply(t, { serviceId: service.id, slotId: slots.h09, slotCount: 2 })
    expect(rejected.status).toBe(400)
    expect(errorCode(rejected.body)).toBe('VALIDATION_ERROR')
    expect(readPath(rejected.body, 'error', 'fieldErrors', 'slotCount')).toEqual([expect.any(String)])
    expect(await t.prisma.appointment.count()).toBe(0)

    for (const slotCount of [0, 25, 1.5]) {
      const invalid = await apply(t, { serviceId: service.id, slotId: slots.h09, slotCount })
      expect(invalid.status).toBe(400)
      expect(readPath(invalid.body, 'error', 'fieldErrors', 'slotCount')).toBeDefined()
    }

    const single = await apply(t, { serviceId: service.id, slotId: slots.h09, slotCount: 1 })
    expect(single.status).toBe(201)
    expect(readPath(single.body, 'data')).toMatchObject({ startTime: '09:00', endTime: '10:00' })
  })

  it('M04：同 key 重送多時段申請回同一回執；時段數不同視為不同內容', async () => {
    const service = await createService(t.prisma, { allowMultiSlot: true })
    const slots = await hourlySlots(service)
    const key = randomUUID()
    const body = { serviceId: service.id, slotId: slots.h09, slotCount: 2 }

    const first = await apply(t, body, key)
    expect(first.status).toBe(201)
    const retry = await apply(t, body, key)
    expect(retry.status).toBe(201)
    expect(retry.body).toEqual(first.body)

    const changed = await apply(t, { ...body, slotCount: 3 }, key)
    expect(changed.status).toBe(409)
    expect(errorCode(changed.body)).toBe('IDEMPOTENCY_CONFLICT')
    expect(await t.prisma.appointment.count()).toBe(1)
    expect(await activeCount(t.prisma, slots.h10)).toBe(1)
  })

  it('M05：併發申請互相重疊的多時段，只有一筆成立、每個時段都不超收', async () => {
    const service = await createService(t.prisma, { allowMultiSlot: true })
    const slots = await hourlySlots(service)

    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        apply(t, {
          serviceId: service.id,
          slotId: index % 2 === 0 ? slots.h09 : slots.h10,
          slotCount: 2,
          participantName: `申請人${index}`,
        }),
      ),
    )
    const statuses = responses.map((response) => response.status)
    expect(statuses.filter((status) => status === 201)).toHaveLength(1)
    for (const response of responses.filter((item) => item.status !== 201)) expect(errorCode(response.body)).toBe('SLOT_FULL')
    for (const slotId of [slots.h09, slots.h10, slots.h11]) expect(await activeCount(t.prisma, slotId)).toBeLessThanOrEqual(1)
    expect(await activeCount(t.prisma, slots.h10)).toBe(1)
  })

  it('M06：後台列表、詳細、時間軸與匯出顯示整段時間；取消一次釋放所有時段', async () => {
    const service = await createService(t.prisma, { allowMultiSlot: true })
    const slots = await hourlySlots(service)
    const id = await applyOk(service.id, slots.h09, 3)

    const list = await admin.get('/api/v1/admin/appointments').expect(200)
    const item = readPath(list.body, 'data', '0')
    expect(item).toMatchObject({
      slotCount: 3,
      slot: { id: slots.h09, startTime: '09:00', endTime: '10:00' },
      endSlot: { id: slots.h11, startTime: '11:00', endTime: '12:00' },
    })

    const detail = await admin.get(`/api/v1/admin/appointments/${id}`).expect(200)
    expect(readPath(detail.body, 'data', 'snapshot')).toMatchObject({ startTime: '09:00', endTime: '12:00' })

    const logs = await admin.get(`/api/v1/admin/appointments/${id}/logs`).expect(200)
    expect(readPath(logs.body, 'data', '0')).toMatchObject({
      action: 'CREATED',
      toSlot: { id: slots.h09 },
      toEndSlot: { id: slots.h11, endTime: '12:00' },
    })

    const csv = await supervisor.get('/api/v1/admin/appointments/export.csv').buffer(true).expect(200)
    expect(csv.text).toContain(',09:00,12:00,')

    // 總覽的今日／近期已確認都以整段時間判斷
    await admin.patch(`/api/v1/admin/appointments/${id}/status`).send({ expectedVersion: 1, status: 'CONFIRMED' }).expect(200)
    const dashboard = await admin.get('/api/v1/admin/dashboard').expect(200)
    expect(JSON.stringify(readPath(dashboard.body, 'data', 'appointments'))).toContain(slots.h11)

    await admin
      .patch(`/api/v1/admin/appointments/${id}/status`)
      .send({ expectedVersion: 2, status: 'CANCELLED', reason: '民眾取消' })
      .expect(200)
    for (const slotId of [slots.h09, slots.h10, slots.h11]) expect(await activeCount(t.prisma, slotId)).toBe(0)
    const status = await publicSlotStatus(service.id)
    expect(status.get(slots.h10)).toBe('AVAILABLE')
    // 終態保留占用紀錄（時段的預約紀錄）
    expect(await heldSlotIds(id)).toHaveLength(3)
  })

  it('M07：改期到另一段多時段、調整長度；不相接或額滿時原預約不變；服務關閉連續預約後不能延長', async () => {
    const service = await createService(t.prisma, { allowMultiSlot: true })
    const slots = await hourlySlots(service)
    const id = await applyOk(service.id, slots.h09, 2)

    const moved = await reschedule(id, { expectedVersion: 1, serviceId: service.id, slotId: slots.h13, slotCount: 2 }).expect(200)
    expect(readPath(moved.body, 'data')).toMatchObject({
      status: 'PENDING',
      slotCount: 2,
      slot: { id: slots.h13 },
      endSlot: { id: slots.h14, endTime: '15:00' },
    })
    expect(await heldSlotIds(id)).toEqual([slots.h13, slots.h14].sort())
    expect(await activeCount(t.prisma, slots.h09)).toBe(0)
    expect(await activeCount(t.prisma, slots.h10)).toBe(0)
    const log = await t.prisma.appointmentLog.findFirstOrThrow({ where: { appointmentId: id, action: 'RESCHEDULED' } })
    expect(log).toMatchObject({ fromSlotId: slots.h09, fromEndSlotId: slots.h10, toSlotId: slots.h13, toEndSlotId: slots.h14 })

    // 縮短、再延長回原本的時段（自己占用的時段不算額滿）
    await reschedule(id, { expectedVersion: 2, serviceId: service.id, slotId: slots.h13, slotCount: 1 }).expect(200)
    expect(await activeCount(t.prisma, slots.h14)).toBe(0)
    await reschedule(id, { expectedVersion: 3, serviceId: service.id, slotId: slots.h13, slotCount: 2 }).expect(200)

    const same = await reschedule(id, { expectedVersion: 4, serviceId: service.id, slotId: slots.h13, slotCount: 2 })
    expect(errorCode(same.body)).toBe('VALIDATION_ERROR')

    // 後面不夠長、或新時段有人：原預約不變
    const tooLong = await reschedule(id, { expectedVersion: 4, serviceId: service.id, slotId: slots.h14, slotCount: 2 })
    expect(errorCode(tooLong.body)).toBe('SLOT_CLOSED')
    await insertAppointment(t.prisma, { serviceId: service.id, slotId: slots.h10 })
    const full = await reschedule(id, { expectedVersion: 4, serviceId: service.id, slotId: slots.h09, slotCount: 2 })
    expect(errorCode(full.body)).toBe('SLOT_FULL')
    expect(await heldSlotIds(id)).toEqual([slots.h13, slots.h14].sort())

    // 服務關閉「可連續預約多個時段」：不能改成更長，但維持原本長度可以搬動
    await t.prisma.bookingService.update({ where: { id: service.id }, data: { allowMultiSlot: false } })
    const longer = await reschedule(id, { expectedVersion: 4, serviceId: service.id, slotId: slots.h09, slotCount: 3 })
    expect(errorCode(longer.body)).toBe('VALIDATION_ERROR')
    expect(readPath(longer.body, 'error', 'fieldErrors', 'slotCount')).toBeDefined()
    await t.prisma.appointment.updateMany({ where: { slotId: slots.h10, id: { not: id } }, data: { status: 'CANCELLED' } })
    const keep = await reschedule(id, { expectedVersion: 4, serviceId: service.id, slotId: slots.h09, slotCount: 2 }).expect(200)
    expect(readPath(keep.body, 'data', 'endSlot', 'id')).toBe(slots.h10)

    // 沒帶 slotCount：維持目前的時段數，不會默默縮成一個時段
    const omitted = await reschedule(id, { expectedVersion: 5, serviceId: service.id, slotId: slots.h13 }).expect(200)
    expect(readPath(omitted.body, 'data')).toMatchObject({ slotCount: 2, endSlot: { id: slots.h14 } })
    expect(await heldSlotIds(id)).toEqual([slots.h13, slots.h14].sort())
  })

  it('M10：服務關閉連續預約後，既有的多時段預約仍可縮短；本筆占用中但已暫停受理的時段仍可沿用', async () => {
    const service = await createService(t.prisma, { allowMultiSlot: true })
    const slots = await hourlySlots(service)
    const id = await applyOk(service.id, slots.h09, 3)
    await t.prisma.bookingService.update({ where: { id: service.id }, data: { allowMultiSlot: false } })
    // 本筆占用中的 10:00 時段暫停受理：縮短時仍可沿用
    await t.prisma.appointmentSlot.update({ where: { id: slots.h10 }, data: { isOpen: false } })

    const same = await reschedule(id, { expectedVersion: 1, serviceId: service.id, slotId: slots.h09, slotCount: 3 })
    expect(errorCode(same.body)).toBe('VALIDATION_ERROR')

    const shorter = await reschedule(id, { expectedVersion: 1, serviceId: service.id, slotId: slots.h09, slotCount: 2 }).expect(200)
    expect(readPath(shorter.body, 'data')).toMatchObject({ slotCount: 2, endSlot: { id: slots.h10 } })
    expect(await heldSlotIds(id)).toEqual([slots.h09, slots.h10].sort())
    expect(await activeCount(t.prisma, slots.h11)).toBe(0)

    // 縮短後不能再變長
    const longer = await reschedule(id, { expectedVersion: 2, serviceId: service.id, slotId: slots.h09, slotCount: 3 })
    expect(errorCode(longer.body)).toBe('VALIDATION_ERROR')
    expect(await heldSlotIds(id)).toEqual([slots.h09, slots.h10].sort())

    // 換服務時只能占一個時段
    const other = await createService(t.prisma)
    await t.prisma.slotService.create({ data: { slotId: slots.h13, serviceId: other.id } })
    await t.prisma.slotService.create({ data: { slotId: slots.h14, serviceId: other.id } })
    const switchLong = await reschedule(id, { expectedVersion: 2, serviceId: other.id, slotId: slots.h13, slotCount: 2 })
    expect(errorCode(switchLong.body)).toBe('VALIDATION_ERROR')
    await reschedule(id, { expectedVersion: 2, serviceId: other.id, slotId: slots.h13, slotCount: 1 }).expect(200)
  })

  it('M08：時段管理把多時段預約的中間時段也算進去（容量下限、起訖固定、移除服務、詳細頁）', async () => {
    const service = await createService(t.prisma, { allowMultiSlot: true })
    const other = await createService(t.prisma)
    const date = futureDate(3)
    const make = (start: string, end: string) =>
      createSlot(t.prisma, { serviceIds: [service.id, other.id], date, startTime: start, endTime: end, capacity: 3 })
    const h09 = await make('09:00', '10:00')
    const h10 = await make('10:00', '11:00')
    await make('11:00', '12:00')
    const firstId = await applyOk(service.id, h09, 3, '甲')
    await applyOk(service.id, h10, 2, '乙')
    const reference = (await t.prisma.appointment.findUniqueOrThrow({ where: { id: firstId } })).reference

    const detail = await admin.get(`/api/v1/admin/slots/${h10}`).expect(200)
    expect(readPath(detail.body, 'data')).toMatchObject({ activeCount: 2, remaining: 1, appointmentCount: 2, timeLocked: true })
    expect(readPath(detail.body, 'data', 'activeAppointments')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ participantName: '甲', startTime: '09:00', endTime: '12:00', slotCount: 3 }),
        expect.objectContaining({ participantName: '乙', startTime: '10:00', endTime: '12:00', slotCount: 2 }),
      ]),
    )

    const lowCapacity = await admin.patch(`/api/v1/admin/slots/${h10}`).send({ expectedVersion: 1, capacity: 1 })
    expect(readPath(lowCapacity.body, 'error', 'fieldErrors', 'capacity')).toEqual([expect.stringContaining('2')])

    const moveTime = await admin.patch(`/api/v1/admin/slots/${h10}`).send({ expectedVersion: 1, startTime: '10:30' })
    expect(readPath(moveTime.body, 'error', 'fieldErrors', 'startTime')).toBeDefined()

    const removeService = await admin.patch(`/api/v1/admin/slots/${h10}`).send({ expectedVersion: 1, serviceIds: [other.id] })
    expect(errorCode(removeService.body)).toBe('VALIDATION_ERROR')
    expect(JSON.stringify(readPath(removeService.body, 'error', 'fieldErrors', 'serviceIds'))).toContain(reference)

    const list = await admin.get('/api/v1/admin/slots').query({ from: date, to: date }).expect(200)
    const rows = readPath(list.body, 'data') as Array<{ id: string; activeCount: number }>
    expect(rows.map((row) => row.activeCount)).toEqual([1, 2, 2])
  })

  it('M09：預約服務設定可開關連續預約並寫入 audit；公開服務資料帶出設定', async () => {
    const service = await createService(t.prisma)
    const before = await admin.get(`/api/v1/admin/booking-services/${service.id}`).expect(200)
    expect(readPath(before.body, 'data', 'allowMultiSlot')).toBe(false)

    const updated = await admin
      .patch(`/api/v1/admin/booking-services/${service.id}`)
      .send({ expectedVersion: 1, allowMultiSlot: true })
      .expect(200)
    expect(readPath(updated.body, 'data')).toMatchObject({ allowMultiSlot: true, version: 2 })
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { resourceId: service.id, action: 'booking_service.updated' } })
    expect(audit.changes).toMatchObject({ allowMultiSlot: { from: false, to: true } })

    const invalid = await admin.patch(`/api/v1/admin/booking-services/${service.id}`).send({ expectedVersion: 2, allowMultiSlot: 'yes' })
    expect(errorCode(invalid.body)).toBe('VALIDATION_ERROR')

    const entry = await admin.get(`/api/v1/admin/content/service/${service.contentEntryId}`).expect(200)
    expect(readPath(entry.body, 'data', 'booking', 'allowMultiSlot')).toBe(true)
  })
})
