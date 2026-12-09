import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  activeCount,
  apply,
  createService,
  createSlot,
  futureDate,
  insertAppointment,
  publishSiteSettings,
  unpublishEntry,
  keysOf,
} from './fixtures'

describe('公開預約申請', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
  })

  it('B01：兩個服務共用 capacity=1 時段，20 個不同 key 平行申請只有一筆成功、一筆占用', async () => {
    const a = await createService(t.prisma)
    const b = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [a.id, b.id], capacity: 1 })

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        apply(t, { serviceId: index % 2 === 0 ? a.id : b.id, slotId, participantName: `申請人${index}` }),
      ),
    )
    const statuses = responses.map((response) => response.status)
    expect(statuses.filter((status) => status === 201)).toHaveLength(1)
    expect(statuses.filter((status) => status === 409)).toHaveLength(19)
    for (const response of responses.filter((item) => item.status === 409)) {
      expect(errorCode(response.body)).toBe('SLOT_FULL')
    }
    expect(await t.prisma.appointment.count({ where: { slotId } })).toBe(1)
    expect(await t.prisma.appointmentLog.count({ where: { action: 'CREATED' } })).toBe(1)
  })

  it('B02：同 key 同內容併發與重試回同一回執且只占一個名額；不同內容回 409；同電話不同對象可各自申請', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 3 })
    const key = randomUUID()
    const body = { serviceId: service.id, slotId, participantName: '王小明', phone: '0912-345-678' }

    const concurrent = await Promise.all(Array.from({ length: 5 }, () => apply(t, body, key)))
    for (const response of concurrent) expect(response.status).toBe(201)
    const references = new Set(concurrent.map((response) => readPath(response.body, 'data', 'reference')))
    expect(references.size).toBe(1)

    // 之後的網路重試（電話格式不同但正規化後相同）
    const retry = await apply(t, { ...body, phone: '+886 912 345 678' }, key)
    expect(retry.status).toBe(201)
    expect(retry.body).toEqual(concurrent[0]?.body)
    expect(await activeCount(t.prisma, slotId)).toBe(1)

    const conflict = await apply(t, { ...body, participantName: '王小華' }, key)
    expect(conflict.status).toBe(409)
    expect(errorCode(conflict.body)).toBe('IDEMPOTENCY_CONFLICT')

    // 家人共用電話：不同 key、不同服務對象
    const family = await apply(t, { ...body, participantName: '王媽媽' })
    expect(family.status).toBe(201)
    expect(await activeCount(t.prisma, slotId)).toBe(2)
  })

  it('B02：同 key 改送到另一個時段（不同內容）也是 409，不會誤判成額滿', async () => {
    const service = await createService(t.prisma)
    const slot1 = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '09:00', endTime: '10:00' })
    const slot2 = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '10:00', endTime: '11:00' })
    const key = randomUUID()
    const [first, second] = await Promise.all([
      apply(t, { serviceId: service.id, slotId: slot1 }, key),
      apply(t, { serviceId: service.id, slotId: slot2 }, key),
    ])
    const codes = [first, second].map((response) => (response.status === 201 ? 'OK' : errorCode(response.body))).sort()
    expect(codes).toEqual(['IDEMPOTENCY_CONFLICT', 'OK'])
    expect(await t.prisma.appointment.count()).toBe(1)
  })

  it('B06（API）：回執只含編號、狀態與申請項目；公開時段不含申請人或內部資料', async () => {
    const service = await createService(t.prisma, { name: '補運祭改' })
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 2 })
    await t.prisma.appointmentSlot.update({ where: { id: slotId }, data: { internalNote: '內部說明' } })

    const response = await apply(t, { serviceId: service.id, slotId, lineId: 'line-id', note: '想詢問細節' })
    expect(response.status).toBe(201)
    const receipt = readPath(response.body, 'data')
    expect(keysOf(receipt)).toEqual(
      ['date', 'endTime', 'endsAt', 'reference', 'serviceName', 'startTime', 'startsAt', 'status'].sort(),
    )
    expect(receipt).toMatchObject({ status: 'PENDING', serviceName: '補運祭改' })
    expect(readPath(response.body, 'data', 'reference')).toMatch(/^NT\d{6}-[2-9A-HJKMNP-Z]{5}$/)

    const slots = await t.http().get('/api/v1/slots').query({ serviceId: service.id }).expect(200)
    const text = JSON.stringify(slots.body)
    for (const secret of ['王小明', '0912345678', 'line-id', '想詢問細節', '內部說明', 'capacity', 'internalNote']) {
      expect(text).not.toContain(secret)
    }
    const slot = readPath(slots.body, 'data', 'slots', '0')
    expect(keysOf(slot)).toEqual(
      ['date', 'endTime', 'endsAt', 'id', 'remaining', 'startTime', 'startsAt', 'status'].sort(),
    )
    expect(slot).toMatchObject({ remaining: 1, status: 'AVAILABLE' })
  })

  it('V02：服務下架或預約關閉後新申請被拒，既有預約與名額保留，主管可處理', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 2 })
    const created = await apply(t, { serviceId: service.id, slotId })
    expect(created.status).toBe(201)

    await unpublishEntry(t.prisma, service.contentEntryId)
    const rejected = await apply(t, { serviceId: service.id, slotId, participantName: '李四' })
    expect(rejected.status).toBe(409)
    expect(errorCode(rejected.body)).toBe('SERVICE_UNAVAILABLE')
    const slots = await t.http().get('/api/v1/slots').query({ serviceId: service.id })
    expect(errorCode(slots.body)).toBe('SERVICE_UNAVAILABLE')

    // 既有預約仍在、仍占名額，主管可確認
    expect(await activeCount(t.prisma, slotId)).toBe(1)
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(t, supervisor)
    const list = await agent.get('/api/v1/admin/appointments').expect(200)
    expect(readPath(list.body, 'meta', 'total')).toBe(1)
    const id = readPath(list.body, 'data', '0', 'id')
    const confirm = await agent.patch(`/api/v1/admin/appointments/${String(id)}/status`).send({ expectedVersion: 1, status: 'CONFIRMED' })
    expect(confirm.status).toBe(200)

    // 預約開關關閉也一樣
    const other = await createService(t.prisma, { bookingEnabled: false })
    const otherSlot = await createSlot(t.prisma, { serviceIds: [other.id], startTime: '13:00', endTime: '14:00' })
    const disabled = await apply(t, { serviceId: other.id, slotId: otherSlot })
    expect(errorCode(disabled.body)).toBe('SERVICE_UNAVAILABLE')
  })

  it('時段關閉、窗口外、不提供該服務、不存在時回 SLOT_CLOSED', async () => {
    const service = await createService(t.prisma)
    const other = await createService(t.prisma)
    const closed = await createSlot(t.prisma, { serviceIds: [service.id], isOpen: false, startTime: '08:00', endTime: '09:00' })
    const outside = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(40) })
    const otherOnly = await createSlot(t.prisma, { serviceIds: [other.id], startTime: '11:00', endTime: '12:00' })
    const today = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(0), startTime: '23:58', endTime: '23:59' })

    for (const slotId of [closed, outside, otherOnly, today, randomUUID()]) {
      const response = await apply(t, { serviceId: service.id, slotId })
      expect(response.status).toBe(409)
      expect(errorCode(response.body)).toBe('SLOT_CLOSED')
    }
    expect(await t.prisma.appointment.count()).toBe(0)
  })

  it('預約窗口讀已發布的網站設定', async () => {
    await publishSiteSettings(t.prisma, { startOffsetDays: 0, days: 60 })
    const service = await createService(t.prisma)
    const far = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(45) })
    const response = await apply(t, { serviceId: service.id, slotId: far })
    expect(response.status).toBe(201)
    const slots = await t.http().get('/api/v1/slots').query({ serviceId: service.id }).expect(200)
    expect(readPath(slots.body, 'data', 'window')).toEqual({ from: futureDate(0), to: futureDate(59) })
  })

  it('驗證：缺 Idempotency-Key、電話格式、欄位長度、未知欄位', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id] })

    const missingKey = await t
      .http()
      .post('/api/v1/appointments')
      .set('Origin', t.config.http.appOrigin)
      .send({ serviceId: service.id, slotId, participantName: '王小明', phone: '0912345678' })
    expect(missingKey.status).toBe(400)
    expect(errorCode(missingKey.body)).toBe('BAD_REQUEST')

    const badKey = await apply(t, { serviceId: service.id, slotId }, 'not-a-uuid')
    expect(errorCode(badKey.body)).toBe('BAD_REQUEST')

    const badPhone = await apply(t, { serviceId: service.id, slotId, phone: '12345' })
    expect(badPhone.status).toBe(400)
    expect(readPath(badPhone.body, 'error', 'fieldErrors', 'phone')).toEqual([expect.any(String)])

    const longName = await apply(t, { serviceId: service.id, slotId, participantName: '名'.repeat(31), note: '字'.repeat(301) })
    expect(errorCode(longName.body)).toBe('VALIDATION_ERROR')
    expect(readPath(longName.body, 'error', 'fieldErrors', 'participantName')).toBeDefined()
    expect(readPath(longName.body, 'error', 'fieldErrors', 'note')).toBeDefined()

    const unknownField = await t
      .http()
      .post('/api/v1/appointments')
      .set('Origin', t.config.http.appOrigin)
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: service.id, slotId, participantName: '王小明', phone: '0912345678', status: 'CONFIRMED' })
    expect(errorCode(unknownField.body)).toBe('VALIDATION_ERROR')

    // 不同來源的 Origin 仍被擋（只略過 CSRF token）
    const crossOrigin = await t
      .http()
      .post('/api/v1/appointments')
      .set('Origin', 'https://evil.example')
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId: service.id, slotId, participantName: '王小明', phone: '0912345678' })
    expect(errorCode(crossOrigin.body)).toBe('CSRF_INVALID')
    expect(await t.prisma.appointment.count()).toBe(0)
  })

  it('公開時段：區分剩餘、額滿、關閉，只列接受該服務的時段', async () => {
    const service = await createService(t.prisma)
    const other = await createService(t.prisma)
    const full = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '09:00', endTime: '10:00' })
    await createSlot(t.prisma, { serviceIds: [service.id, other.id], startTime: '10:00', endTime: '11:00', capacity: 3 })
    await createSlot(t.prisma, { serviceIds: [service.id], startTime: '11:00', endTime: '12:00', isOpen: false })
    await createSlot(t.prisma, { serviceIds: [other.id], startTime: '13:00', endTime: '14:00' })
    await insertAppointment(t.prisma, { serviceId: service.id, slotId: full })

    const response = await t.http().get('/api/v1/slots').query({ serviceId: service.id }).expect(200)
    const slots = readPath(response.body, 'data', 'slots')
    expect(slots).toEqual([
      expect.objectContaining({ startTime: '09:00', status: 'FULL', remaining: 0 }),
      expect.objectContaining({ startTime: '10:00', status: 'AVAILABLE', remaining: 3 }),
      expect.objectContaining({ startTime: '11:00', status: 'CLOSED', remaining: 0 }),
    ])

    const missing = await t.http().get('/api/v1/slots').query({ serviceId: randomUUID() })
    expect(missing.status).toBe(404)
  })

  it('限流：公開申請超過上限回 429', async () => {
    const limited = await createTestApp({ env: { RATE_LIMIT_PUBLIC_LIMIT: '2' } })
    try {
      const service = await createService(limited.prisma)
      const slotId = await createSlot(limited.prisma, { serviceIds: [service.id], capacity: 5 })
      const results = []
      for (let index = 0; index < 3; index += 1) results.push(await apply(limited, { serviceId: service.id, slotId }))
      expect(results.map((response) => response.status)).toEqual([201, 201, 429])
      expect(errorCode(results[2]?.body)).toBe('RATE_LIMITED')
    } finally {
      await limited.close()
    }
  })
})
