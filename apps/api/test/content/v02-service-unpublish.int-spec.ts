import type { Response } from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import {
  API,
  type Actor,
  bookAppointment,
  bookingServiceOf,
  createEntry,
  createPublished,
  createSlot,
  enableBooking,
  expectError,
  expectStatus,
  isSuccess,
  loginActor,
  publicGet,
  readArray,
  servicePayload,
  uniqueSlug,
  versionOf,
} from './support'

// V02（內容端）：下架服務停止新申請，原預約與名額紀錄保留，主管可人工處理；
// 下架前顯示並確認未來有效預約數；下架與預約建立併發時結果一致

describe('V02：服務下架與預約', () => {
  let t: TestApp
  let supervisor: Actor

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    supervisor = await loginActor(t, 'SUPERVISOR')
  })

  async function bookableService(name: string) {
    const slug = uniqueSlug('svc')
    const entry = await createPublished(supervisor.content, 'service', servicePayload({ name }), slug)
    const serviceId = await enableBooking(t.prisma, entry.id)
    const slotId = await createSlot(t.prisma, [serviceId], { capacity: 5 })
    return { entry, slug, serviceId, slotId }
  }

  it('V02 新服務建立穩定的預約服務身分，預設未發布、預約關閉', async () => {
    const created = await createEntry(supervisor.content, 'service', servicePayload({ name: '新服務' }), uniqueSlug('svc'))
    const booking = await bookingServiceOf(t.prisma, created.id)
    expect(booking.bookingEnabled).toBe(false)
    const detail = await supervisor.content.detail('service', created.id)
    expect(readPath(detail.body, 'data', 'booking', 'serviceId')).toBe(booking.id)
    expect(readPath(detail.body, 'data', 'booking', 'bookingEnabled')).toBe(false)
    expect(readPath(detail.body, 'data', 'published')).toBeNull()

    // 改文案不換預約服務身分
    const saved = await supervisor.content.saveDraft('service', created.id, {
      expectedVersion: created.version,
      payload: servicePayload({ name: '改名後的服務' }),
    })
    expectStatus(saved, 200)
    const after = await bookingServiceOf(t.prisma, created.id)
    expect(after.id).toBe(booking.id)
    expect(after.code).toBe(booking.code)
  })

  it('V02 下架前顯示未來有效預約數；未確認時 409，確認後下架；停止新申請，原預約與時段保留，主管可人工處理', async () => {
    const { entry, slug, serviceId, slotId } = await bookableService('補運祭改')
    const booked = await bookAppointment(t, serviceId, slotId)
    expectStatus(booked, 201)
    const reference = readString(booked.body, 'data', 'reference')
    const publicDetail = await publicGet(t, `services/${slug}`)
    expect(readPath(publicDetail.body, 'data', 'booking', 'enabled')).toBe(true)

    const impact = await supervisor.content.impact('service', entry.id)
    expectStatus(impact, 200)
    expect(readPath(impact.body, 'data', 'futureActiveAppointments')).toBe(1)

    // 未帶確認數量
    const unconfirmed = await supervisor.content.unpublish('service', entry.id, { expectedVersion: entry.version, reason: '暫停服務' })
    expectError(unconfirmed, 409, 'CONFLICT')
    expect(readPath(unconfirmed.body, 'error', 'futureActiveAppointments')).toBe(1)
    // 確認數量少於實際數量
    const understated = await supervisor.content.unpublish('service', entry.id, {
      expectedVersion: entry.version,
      reason: '暫停服務',
      confirmedActiveAppointments: 0,
    })
    expectError(understated, 409, 'CONFLICT')
    expect((await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: entry.id } })).publishedRevisionId).not.toBeNull()

    const unpublished = await supervisor.content.unpublish('service', entry.id, {
      expectedVersion: entry.version,
      reason: '暫停服務',
      confirmedActiveAppointments: 1,
    })
    expectStatus(unpublished, 200)

    // 官網不再列出；新申請被拒
    expectError(await publicGet(t, `services/${slug}`), 404, 'NOT_FOUND')
    const services = await publicGet(t, 'services')
    expect(readArray(services.body, 'data')).toHaveLength(0)
    expectError(await bookAppointment(t, serviceId, slotId), 409, 'SERVICE_UNAVAILABLE')

    // 預約服務設定：不可預約，但未來有效預約數仍在
    const bookingAdmin = await supervisor.agent.get(`${API}/admin/booking-services/${serviceId}`)
    expectStatus(bookingAdmin, 200)
    expect(readPath(bookingAdmin.body, 'data', 'bookable')).toBe(false)
    expect(readPath(bookingAdmin.body, 'data', 'publicStatus')).toBe('UNPUBLISHED')
    expect(readPath(bookingAdmin.body, 'data', 'futureActiveAppointmentCount')).toBe(1)

    // 原預約、時段與名額紀錄保留
    const appointment = await t.prisma.appointment.findUniqueOrThrow({ where: { reference }, select: { id: true, status: true, slotId: true, version: true } })
    expect(appointment.status).toBe('PENDING')
    expect(appointment.slotId).toBe(slotId)
    expect(await t.prisma.appointmentSlot.count({ where: { id: slotId } })).toBe(1)

    // 主管可人工處理（例如取消並說明原因）
    const view = await supervisor.agent.get(`${API}/admin/appointments/${appointment.id}`)
    expectStatus(view, 200)
    const cancelled = await supervisor.agent
      .patch(`${API}/admin/appointments/${appointment.id}/status`)
      .send({ expectedVersion: appointment.version, status: 'CANCELLED', reason: '服務暫停，已電話聯繫' })
    expectStatus(cancelled, 200)
  })

  it('V02 封存服務同樣需要確認未來有效預約數，封存後停止新申請', async () => {
    const { entry, serviceId, slotId } = await bookableService('命盤論事')
    expectStatus(await bookAppointment(t, serviceId, slotId), 201)
    const unconfirmed = await supervisor.content.archive('service', entry.id, { expectedVersion: entry.version, reason: '停辦' })
    expectError(unconfirmed, 409, 'CONFLICT')
    expect(readPath(unconfirmed.body, 'error', 'futureActiveAppointments')).toBe(1)
    const archived = await supervisor.content.archive('service', entry.id, { expectedVersion: entry.version, reason: '停辦', confirmedActiveAppointments: 1 })
    expectStatus(archived, 200)
    expect(versionOf(archived)).toBeGreaterThan(entry.version)
    expectError(await bookAppointment(t, serviceId, slotId), 409, 'SERVICE_UNAVAILABLE')
    expect(await t.prisma.appointment.count({ where: { serviceId } })).toBe(1)
  })

  it('V02 併發：下架與預約建立同時發生，只有一方成功；不會在下架後產生新預約', async () => {
    for (let round = 0; round < 6; round += 1) {
      const { entry, serviceId, slotId } = await bookableService(`併發服務${round}`)
      const [booking, unpublish]: Response[] = await Promise.all([
        bookAppointment(t, serviceId, slotId),
        supervisor.content.unpublish('service', entry.id, { expectedVersion: entry.version, reason: '併發測試', confirmedActiveAppointments: 0 }),
      ])
      const outcomes = `booking=${booking.status} ${JSON.stringify(booking.body)}\nunpublish=${unpublish.status} ${JSON.stringify(unpublish.body)}`
      expect([isSuccess(booking), isSuccess(unpublish)].filter(Boolean), outcomes).toHaveLength(1)
      const appointments = await t.prisma.appointment.count({ where: { serviceId } })
      const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: entry.id }, select: { publishedRevisionId: true } })
      if (isSuccess(unpublish)) {
        expectError(booking, 409, 'SERVICE_UNAVAILABLE')
        expect(appointments, outcomes).toBe(0)
        expect(row.publishedRevisionId).toBeNull()
      } else {
        expectError(unpublish, 409, 'CONFLICT')
        expect(appointments, outcomes).toBe(1)
        expect(row.publishedRevisionId).not.toBeNull()
      }
    }
  })
})
