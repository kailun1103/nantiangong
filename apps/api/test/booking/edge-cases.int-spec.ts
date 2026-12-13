import { randomUUID } from 'node:crypto'
import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '../../src/common/time/taipei-time'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import { activeCount, apply, createService, createSlot, futureDate, insertAppointment } from './fixtures'

// 預約、時段與預約服務設定的邊界情況：覆蓋率報告列出、既有測試沒有走到的分支。
// 重點是「被拒絕時資料保持原樣」與「沒有變更時不遞增版本、不寫紀錄」

const HOUR_MS = 60 * 60 * 1000

describe('預約：補充的邊界情況', () => {
  let t: TestApp
  let admin: TestAgent

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    admin = (await loginAs(t, await createAdminUser(t.prisma))).agent
  })

  function reschedule(id: string, body: Record<string, unknown>) {
    return admin.patch(`/api/v1/admin/appointments/${id}/reschedule`).send({ reason: '改時間', ...body })
  }

  function patchSlot(id: string, body: Record<string, unknown>) {
    return admin.patch(`/api/v1/admin/slots/${id}`).send(body)
  }

  it('公開申請：服務不存在時回 SERVICE_UNAVAILABLE，不建立預約也不占名額', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id] })

    const response = await apply(t, { serviceId: randomUUID(), slotId })
    expect(response.status).toBe(409)
    expect(errorCode(response.body)).toBe('SERVICE_UNAVAILABLE')
    expect(await t.prisma.appointment.count()).toBe(0)
    expect(await activeCount(t.prisma, slotId)).toBe(0)
  })

  it('改期被拒時原預約不變：版本過期、服務不存在、時段不存在、新時段已開始、已取消的預約', async () => {
    const service = await createService(t.prisma)
    const source = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '09:00', endTime: '10:00' })
    const target = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '11:00', endTime: '12:00' })
    const started = await createSlot(t.prisma, {
      serviceIds: [service.id],
      startsAt: new Date(Date.now() - HOUR_MS / 2),
      endsAt: new Date(Date.now() + HOUR_MS / 2),
    })
    const id = await insertAppointment(t.prisma, { serviceId: service.id, slotId: source })

    const stale = await reschedule(id, { expectedVersion: 2, serviceId: service.id, slotId: target })
    expect(stale.status).toBe(409)
    expect(errorCode(stale.body)).toBe('EDIT_CONFLICT')

    const unknownService = await reschedule(id, { expectedVersion: 1, serviceId: randomUUID(), slotId: target })
    expect(errorCode(unknownService.body)).toBe('VALIDATION_ERROR')
    expect(readPath(unknownService.body, 'error', 'fieldErrors', 'serviceId')).toEqual(['找不到此服務'])

    const unknownSlot = await reschedule(id, { expectedVersion: 1, serviceId: service.id, slotId: randomUUID() })
    expect(unknownSlot.status).toBe(404)
    expect(errorCode(unknownSlot.body)).toBe('NOT_FOUND')

    const alreadyStarted = await reschedule(id, { expectedVersion: 1, serviceId: service.id, slotId: started })
    expect(errorCode(alreadyStarted.body)).toBe('SLOT_CLOSED')
    expect(readString(alreadyStarted.body, 'error', 'message')).toContain('已開始')

    // 以上都沒有改變預約，也沒有寫紀錄
    expect(await t.prisma.appointment.findUniqueOrThrow({ where: { id } })).toMatchObject({ slotId: source, version: 1 })
    expect(await activeCount(t.prisma, source)).toBe(1)
    expect(await activeCount(t.prisma, target)).toBe(0)
    expect(await t.prisma.appointmentLog.count({ where: { appointmentId: id } })).toBe(1)

    // 終態不能改期
    await admin.patch(`/api/v1/admin/appointments/${id}/status`).send({ expectedVersion: 1, status: 'CANCELLED', reason: '民眾取消' }).expect(200)
    const cancelled = await reschedule(id, { expectedVersion: 2, serviceId: service.id, slotId: target })
    expect(errorCode(cancelled.body)).toBe('INVALID_TRANSITION')
    expect(await t.prisma.appointment.findUniqueOrThrow({ where: { id } })).toMatchObject({ slotId: source, status: 'CANCELLED', version: 2 })
    expect(await activeCount(t.prisma, target)).toBe(0)
  })

  it('不存在的預約：詳細、紀錄、狀態、改期、備註都回 404', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id] })
    const missing = randomUUID()
    const responses = await Promise.all([
      admin.get(`/api/v1/admin/appointments/${missing}`),
      admin.get(`/api/v1/admin/appointments/${missing}/logs`),
      admin.patch(`/api/v1/admin/appointments/${missing}/status`).send({ expectedVersion: 1, status: 'CONFIRMED' }),
      reschedule(missing, { expectedVersion: 1, serviceId: service.id, slotId }),
      admin.patch(`/api/v1/admin/appointments/${missing}/notes`).send({ expectedVersion: 1, internalNote: '備註' }),
    ])
    for (const response of responses) {
      expect(response.status, JSON.stringify(response.body)).toBe(404)
      expect(readString(response.body, 'error', 'message')).toBe('找不到此預約')
    }
  })

  it('時段改時間：與其他時段重疊、改到過去、結束不晚於開始都被拒，時段保持原樣', async () => {
    const service = await createService(t.prisma)
    const date = futureDate(3)
    await createSlot(t.prisma, { serviceIds: [service.id], date, startTime: '09:00', endTime: '10:00' })
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], date, startTime: '11:00', endTime: '12:00' })

    const overlap = await patchSlot(slotId, { expectedVersion: 1, startTime: '09:30' })
    expect(overlap.status).toBe(409)
    expect(errorCode(overlap.body)).toBe('SLOT_OVERLAP')
    expect(readString(overlap.body, 'error', 'message')).toContain(`${date} 09:00–10:00`)
    expect(readPath(overlap.body, 'error', 'fieldErrors', 'startTime')).toBeDefined()

    const past = await patchSlot(slotId, { expectedVersion: 1, date: futureDate(-1) })
    expect(readPath(past.body, 'error', 'fieldErrors', 'startTime')).toEqual(['不能改到已開始的時間'])

    const reversed = await patchSlot(slotId, { expectedVersion: 1, endTime: '10:30' })
    expect(readPath(reversed.body, 'error', 'fieldErrors', 'endTime')).toEqual(['結束時間必須晚於開始時間'])

    const detail = await admin.get(`/api/v1/admin/slots/${slotId}`).expect(200)
    expect(readPath(detail.body, 'data')).toMatchObject({ date, startTime: '11:00', endTime: '12:00', version: 1 })
    expect(await t.prisma.auditLog.count({ where: { action: 'slot.updated' } })).toBe(0)

    // 沒有預約紀錄時可以改到不重疊的時間（相接不算重疊）
    const moved = await patchSlot(slotId, { expectedVersion: 1, startTime: '10:00', endTime: '11:00' }).expect(200)
    expect(readPath(moved.body, 'data')).toMatchObject({ startTime: '10:00', endTime: '11:00', version: 2 })
  })

  it('時段內部說明：修改會寫紀錄；送出與目前相同的值不遞增版本、不寫紀錄', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 2 })

    const noted = await patchSlot(slotId, { expectedVersion: 1, internalNote: '需兩位接待' }).expect(200)
    expect(readPath(noted.body, 'data')).toMatchObject({ internalNote: '需兩位接待', version: 2 })
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'slot.updated', resourceId: slotId } })
    expect(audit.changes).toEqual({ internalNote: { from: null, to: '需兩位接待' } })

    const date = readString(noted.body, 'data', 'date')
    const same = await patchSlot(slotId, {
      expectedVersion: 2,
      date,
      startTime: '09:00',
      endTime: '10:00',
      capacity: 2,
      isOpen: true,
      internalNote: '需兩位接待',
      serviceIds: [service.id.toUpperCase()],
    }).expect(200)
    expect(readPath(same.body, 'data', 'version')).toBe(2)
    expect(await t.prisma.auditLog.count({ where: { action: 'slot.updated' } })).toBe(1)
  })

  it('時段加入新的服務：民眾在該服務的可預約時段看得到；加入不存在的服務被拒', async () => {
    const a = await createService(t.prisma)
    const b = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [a.id] })

    const before = await t.http().get('/api/v1/slots').query({ serviceId: b.id }).expect(200)
    expect(readPath(before.body, 'data', 'slots')).toEqual([])

    const added = await patchSlot(slotId, { expectedVersion: 1, serviceIds: [a.id, b.id] }).expect(200)
    expect(readPath(added.body, 'data', 'services')).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: a.id }), expect.objectContaining({ id: b.id })]),
    )
    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'slot.updated', resourceId: slotId } })
    expect(audit.changes).toEqual({ serviceIds: { from: [a.id], to: [a.id, b.id].sort() } })

    const after = await t.http().get('/api/v1/slots').query({ serviceId: b.id }).expect(200)
    expect(readPath(after.body, 'data', 'slots')).toEqual([expect.objectContaining({ id: slotId, status: 'AVAILABLE' })])

    const unknown = await patchSlot(slotId, { expectedVersion: 2, serviceIds: [a.id, randomUUID()] })
    expect(readPath(unknown.body, 'error', 'fieldErrors', 'serviceIds')).toEqual(['包含不存在的服務'])
    expect(await t.prisma.slotService.count({ where: { slotId } })).toBe(2)
  })

  it('預約改期離開的時段：沒有有效預約，但列表與詳細仍標示時間已固定', async () => {
    const service = await createService(t.prisma)
    const date = futureDate(3)
    const source = await createSlot(t.prisma, { serviceIds: [service.id], date, startTime: '09:00', endTime: '10:00' })
    const target = await createSlot(t.prisma, { serviceIds: [service.id], date, startTime: '10:00', endTime: '11:00' })
    const untouched = await createSlot(t.prisma, { serviceIds: [service.id], date, startTime: '13:00', endTime: '14:00' })
    const id = await insertAppointment(t.prisma, { serviceId: service.id, slotId: source })
    await reschedule(id, { expectedVersion: 1, serviceId: service.id, slotId: target }).expect(200)

    const detail = await admin.get(`/api/v1/admin/slots/${source}`).expect(200)
    expect(readPath(detail.body, 'data')).toMatchObject({ activeCount: 0, appointmentCount: 0, timeLocked: true, activeAppointments: [] })

    const list = await admin.get('/api/v1/admin/slots').query({ from: date, to: date }).expect(200)
    const items = readPath(list.body, 'data')
    if (!Array.isArray(items)) throw new Error(`預期時段列表為陣列：${JSON.stringify(list.body)}`)
    const byId = new Map(items.map((slot: unknown) => [readString(slot, 'id'), readPath(slot, 'timeLocked')]))
    expect(byId.get(source)).toBe(true)
    expect(byId.get(target)).toBe(true)
    expect(byId.get(untouched)).toBe(false)
  })

  it('時段查詢：日期顛倒回欄位錯誤；不存在的時段 404；查詢範圍完全超出開放日期時回空清單', async () => {
    const service = await createService(t.prisma)
    await createSlot(t.prisma, { serviceIds: [service.id] })

    const adminReversed = await admin.get('/api/v1/admin/slots').query({ from: futureDate(5), to: futureDate(1) })
    expect(readPath(adminReversed.body, 'error', 'fieldErrors', 'to')).toEqual(['結束日期不可早於開始日期'])

    const missing = await admin.get(`/api/v1/admin/slots/${randomUUID()}`)
    expect(missing.status).toBe(404)

    const publicReversed = await t.http().get('/api/v1/slots').query({ serviceId: service.id, from: futureDate(5), to: futureDate(1) })
    expect(readPath(publicReversed.body, 'error', 'fieldErrors', 'to')).toEqual(['結束日期不可早於開始日期'])

    // 預設窗口為明天起 30 天；要求 40～45 天後，與窗口沒有交集
    const outside = await t.http().get('/api/v1/slots').query({ serviceId: service.id, from: futureDate(40), to: futureDate(45) }).expect(200)
    expect(readPath(outside.body, 'data')).toEqual({
      serviceId: service.id,
      window: { from: futureDate(1), to: futureDate(30) },
      slots: [],
    })
  })

  it('複製時段：來源不存在、數量超過上限被拒；本次複製的時段彼此重疊時後者標示衝突', async () => {
    const service = await createService(t.prisma)
    const first = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(2), startTime: '09:00', endTime: '10:00' })
    const second = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(3), startTime: '09:30', endTime: '10:30' })

    const unknown = await admin
      .post('/api/v1/admin/slots/copy')
      .send({ sourceSlotIds: [first, randomUUID()], targetDates: [futureDate(5)], dryRun: true })
    expect(readPath(unknown.body, 'error', 'fieldErrors', 'sourceSlotIds')).toEqual(['包含不存在的時段'])

    // 9 個時段 × 62 天 = 558 個，超過一次 500 個的上限（在查資料庫之前就擋下）
    const manyDates = Array.from({ length: 62 }, (_, index) => addDays(futureDate(1), index))
    const tooMany = await admin
      .post('/api/v1/admin/slots/copy')
      .send({ sourceSlotIds: Array.from({ length: 9 }, () => randomUUID()), targetDates: manyDates, dryRun: true })
    expect(readPath(tooMany.body, 'error', 'fieldErrors', 'targetDates')).toEqual(['一次最多產生 500 個時段，請減少時段或日期'])

    // 預覽：第二個與同批第一個重疊
    const preview = await admin
      .post('/api/v1/admin/slots/copy')
      .send({ sourceSlotIds: [first, second], targetDates: [futureDate(5)], dryRun: true })
      .expect(200)
    expect(readPath(preview.body, 'data', 'items')).toEqual([
      expect.objectContaining({ sourceSlotId: first, startTime: '09:00', status: 'READY' }),
      expect.objectContaining({ sourceSlotId: second, startTime: '09:30', status: 'CONFLICT', message: '與本次複製的其他時段重疊' }),
    ])
    expect(readPath(preview.body, 'data')).toMatchObject({ okCount: 1, failedCount: 1 })
    expect(await t.prisma.appointmentSlot.count()).toBe(2)

    // 實際執行：第一個建立後，第二個與剛建立的時段重疊，不建立。
    // 訊息與預覽相同（是同批互相重疊，不是「既有時段」）；重疊對象已建立，附上它的編號方便查看
    const executed = await admin
      .post('/api/v1/admin/slots/copy')
      .send({ sourceSlotIds: [first, second], targetDates: [futureDate(5)], dryRun: false })
      .expect(200)
    const createdId = readString(executed.body, 'data', 'items', '0', 'createdSlotId')
    expect(readPath(executed.body, 'data', 'items', '1')).toMatchObject({
      sourceSlotId: second,
      status: 'CONFLICT',
      message: '與本次複製的其他時段重疊',
      conflictSlotIds: [createdId],
      createdSlotId: null,
    })
    expect(readPath(executed.body, 'data')).toMatchObject({ okCount: 1, failedCount: 1 })
    expect(await t.prisma.appointmentSlot.count()).toBe(3)
  })

  it('複製時段：同時與既有時段和同批時段重疊時，執行與預覽回報相同的衝突（只列既有時段）', async () => {
    const service = await createService(t.prisma)
    const first = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(2), startTime: '09:00', endTime: '10:00' })
    const second = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(3), startTime: '09:30', endTime: '10:30' })
    // 目標日已有 10:15–10:45：只和第二個（09:30–10:30）重疊，不和第一個（09:00–10:00）重疊
    const blocker = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(5), startTime: '10:15', endTime: '10:45' })
    const body = { sourceSlotIds: [first, second], targetDates: [futureDate(5)] }
    const expectedSecond = {
      sourceSlotId: second,
      status: 'CONFLICT',
      message: `與既有時段重疊：${futureDate(5)} 10:15–10:45`,
      conflictSlotIds: [blocker],
      createdSlotId: null,
    }

    const preview = await admin.post('/api/v1/admin/slots/copy').send({ ...body, dryRun: true }).expect(200)
    expect(readPath(preview.body, 'data', 'items', '0')).toMatchObject({ sourceSlotId: first, status: 'READY' })
    expect(readPath(preview.body, 'data', 'items', '1')).toMatchObject(expectedSecond)

    const executed = await admin.post('/api/v1/admin/slots/copy').send({ ...body, dryRun: false }).expect(200)
    expect(readPath(executed.body, 'data', 'items', '0')).toMatchObject({ sourceSlotId: first, status: 'CREATED' })
    expect(readPath(executed.body, 'data', 'items', '1')).toMatchObject(expectedSecond)
    expect(readPath(executed.body, 'data')).toMatchObject({ okCount: 1, failedCount: 1 })
    expect(await t.prisma.appointmentSlot.count()).toBe(4)
  })

  it('預約服務設定：送出與目前相同的值不遞增版本、不寫紀錄；不存在的服務 404', async () => {
    const service = await createService(t.prisma, { bookingEnabled: true, allowMultiSlot: false })

    const same = await admin
      .patch(`/api/v1/admin/booking-services/${service.id}`)
      .send({ expectedVersion: 1, bookingEnabled: true, allowMultiSlot: false })
      .expect(200)
    expect(readPath(same.body, 'data')).toMatchObject({ version: 1, bookingEnabled: true, updatedBy: null })
    expect(await t.prisma.auditLog.count({ where: { resourceType: 'booking_service' } })).toBe(0)

    const missing = await admin.get(`/api/v1/admin/booking-services/${randomUUID()}`)
    expect(missing.status).toBe(404)
    const missingPatch = await admin.patch(`/api/v1/admin/booking-services/${randomUUID()}`).send({ expectedVersion: 1, bookingEnabled: false })
    expect(missingPatch.status).toBe(404)
  })
})
