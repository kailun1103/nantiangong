import { randomUUID } from 'node:crypto'
import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addDays, taipeiToday } from '../../src/common/time/taipei-time'
import { createTestApp, errorCode, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import {
  API,
  type Actor,
  bookingServiceOf,
  createEntry,
  createPublished,
  loginActor,
  publicGet,
  publishEntry,
  saveDraftOk,
  servicePayload,
  uniqueSlug,
} from '../content/support'

// V01（整合）：新服務要先「發布 → 開啟預約 → 配置時段」才能申請，全部經真實 API；
// 改服務文案（重新發布）不改既有預約的服務身分與快照

describe('QA V01：新服務上線流程與既有預約身分', () => {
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

  function apply(serviceId: string, slotId: string, key: string = randomUUID(), participantName = '王小明') {
    return t
      .http()
      .post(`${API}/appointments`)
      .set('Origin', t.config.http.appOrigin)
      .set('Idempotency-Key', key)
      .send({ serviceId, slotId, participantName, phone: '0912-345-678' })
  }

  function setBooking(agent: TestAgent, serviceId: string, expectedVersion: number, bookingEnabled: boolean) {
    return agent.patch(`${API}/admin/booking-services/${serviceId}`).send({ expectedVersion, bookingEnabled })
  }

  async function createSlotViaApi(agent: TestAgent, serviceIds: string[], startTime: string, endTime: string): Promise<string> {
    const response = await agent
      .post(`${API}/admin/slots`)
      .send({ date: addDays(taipeiToday(), 3), startTime, endTime, serviceIds, capacity: 2 })
    expect(response.status, JSON.stringify(response.body)).toBe(201)
    return readString(response.body, 'data', 'id')
  }

  it('V01 未發布、未開啟預約、沒有時段時都不能申請；三者齊備後才可申請', async () => {
    // 另一個已可預約的服務，提供「不含新服務」的時段
    const otherEntry = await createPublished(supervisor.content, 'service', servicePayload({ name: '既有服務' }), uniqueSlug('svc'))
    const other = await bookingServiceOf(t.prisma, otherEntry.id)
    await setBooking(supervisor.agent, other.id, 1, true).expect(200)
    const otherSlot = await createSlotViaApi(supervisor.agent, [other.id], '09:00', '10:00')

    // 1. 新服務剛建立：未發布、預約關閉
    const slug = uniqueSlug('svc')
    const created = await createEntry(supervisor.content, 'service', servicePayload({ name: '新服務' }), slug)
    const service = await bookingServiceOf(t.prisma, created.id)
    expect(service.bookingEnabled).toBe(false)
    expect(errorCode((await apply(service.id, otherSlot)).body)).toBe('SERVICE_UNAVAILABLE')

    // 2. 先開啟預約、但尚未發布：仍不可申請，公開時段查詢也拒絕
    await setBooking(supervisor.agent, service.id, 1, true).expect(200)
    const slotWhileDraft = await createSlotViaApi(supervisor.agent, [service.id], '10:00', '11:00')
    const draftApply = await apply(service.id, slotWhileDraft)
    expect(draftApply.status).toBe(409)
    expect(errorCode(draftApply.body)).toBe('SERVICE_UNAVAILABLE')
    expect(errorCode((await t.http().get(`${API}/slots`).query({ serviceId: service.id })).body)).toBe('SERVICE_UNAVAILABLE')
    expect((await publicGet(t, `services/${slug}`)).status).toBe(404)

    // 3. 發布但關閉預約：公開頁顯示不可預約，申請被拒
    await setBooking(supervisor.agent, service.id, 2, false).expect(200)
    await publishEntry(supervisor.content, 'service', created.id, created.version)
    const detail = await publicGet(t, `services/${slug}`).expect(200)
    expect(readPath(detail.body, 'data', 'booking')).toEqual({ serviceId: service.id, enabled: false, specialDateOnly: false, allowMultiSlot: false })
    expect(errorCode((await apply(service.id, slotWhileDraft)).body)).toBe('SERVICE_UNAVAILABLE')

    // 4. 發布且開啟預約，但時段不含此服務：公開時段只列有加入的時段；不含此服務的時段回 SLOT_CLOSED
    await setBooking(supervisor.agent, service.id, 3, true).expect(200)
    await t.prisma.slotService.deleteMany({ where: { serviceId: service.id } })
    const noSlots = await t.http().get(`${API}/slots`).query({ serviceId: service.id }).expect(200)
    expect(readPath(noSlots.body, 'data', 'slots')).toEqual([])
    const wrongSlot = await apply(service.id, otherSlot)
    expect(wrongSlot.status).toBe(409)
    expect(errorCode(wrongSlot.body)).toBe('SLOT_CLOSED')
    expect(await t.prisma.appointment.count()).toBe(0)

    // 5. 配置時段後才可申請
    const slotId = await createSlotViaApi(supervisor.agent, [service.id], '13:00', '14:00')
    const slots = await t.http().get(`${API}/slots`).query({ serviceId: service.id }).expect(200)
    expect(readPath(slots.body, 'data', 'slots')).toEqual([expect.objectContaining({ id: slotId, status: 'AVAILABLE' })])
    const ok = await apply(service.id, slotId)
    expect(ok.status).toBe(201)
    expect(readPath(ok.body, 'data', 'serviceName')).toBe('新服務')
  })

  it('V01 改服務文案並重新發布：預約服務 id／code 不變，既有預約保留原快照與原回執，新申請用新名稱', async () => {
    const slug = uniqueSlug('svc')
    const published = await createPublished(supervisor.content, 'service', servicePayload({ name: '補運祭改' }), slug)
    const service = await bookingServiceOf(t.prisma, published.id)
    await setBooking(supervisor.agent, service.id, 1, true).expect(200)
    const slotId = await createSlotViaApi(supervisor.agent, [service.id], '09:00', '10:00')
    const key = randomUUID()
    const first = await apply(service.id, slotId, key)
    expect(first.status).toBe(201)
    const reference = readString(first.body, 'data', 'reference')

    // 改名、改代稱以外的文案並重新發布（slug 發布後固定）
    const version = await saveDraftOk(supervisor.content, 'service', published.id, {
      expectedVersion: published.version,
      payload: servicePayload({ name: '補運改運', tagline: '新的說明文字。' }),
    })
    await publishEntry(supervisor.content, 'service', published.id, version)

    const after = await bookingServiceOf(t.prisma, published.id)
    expect(after).toMatchObject({ id: service.id, code: service.code, bookingEnabled: true })

    // 既有預約：服務身分不變、快照保留申請當時的名稱
    const row = await t.prisma.appointment.findUniqueOrThrow({ where: { reference } })
    const detail = await supervisor.agent.get(`${API}/admin/appointments/${row.id}`).expect(200)
    expect(readPath(detail.body, 'data', 'service', 'id')).toBe(service.id)
    expect(readPath(detail.body, 'data', 'snapshot')).toMatchObject({ serviceCode: service.code, serviceName: '補運祭改' })
    expect(readPath(detail.body, 'data', 'serviceNameSnapshot')).toBe('補運祭改')

    // 同 key 重送仍回原回執（不因改名而變成不同內容或重複占名額）
    const replay = await apply(service.id, slotId, key)
    expect(replay.status).toBe(201)
    expect(replay.body).toEqual(first.body)
    expect(await t.prisma.appointment.count()).toBe(1)

    // 新申請使用新名稱
    const second = await apply(service.id, slotId, randomUUID(), '李四')
    expect(second.status).toBe(201)
    expect(readPath(second.body, 'data', 'serviceName')).toBe('補運改運')
    const publicDetail = await publicGet(t, `services/${slug}`).expect(200)
    expect(readPath(publicDetail.body, 'data', 'name')).toBe('補運改運')
  })
})
