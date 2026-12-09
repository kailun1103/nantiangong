import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import { activeCount, apply, createService, createSlot, futureDate, insertAppointment, publishSiteSettings } from './fixtures'

describe('時段設定', () => {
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

  function createViaApi(body: Record<string, unknown>) {
    return admin.post('/api/v1/admin/slots').send(body)
  }

  it('S01：併發建立重疊時段被資料庫限制阻擋；相接時段可建立', async () => {
    const service = await createService(t.prisma)
    const date = futureDate(5)
    const responses = await Promise.all(
      ['09:00', '09:30', '09:15', '09:45'].map((startTime, index) =>
        createViaApi({ date, startTime, endTime: index % 2 === 0 ? '10:00' : '10:30', serviceIds: [service.id] }),
      ),
    )
    expect(responses.filter((response) => response.status === 201)).toHaveLength(1)
    for (const response of responses.filter((item) => item.status !== 201)) {
      expect(response.status).toBe(409)
      expect(errorCode(response.body)).toBe('SLOT_OVERLAP')
      expect(readString(response.body, 'error', 'message')).toContain(date)
    }
    expect(await t.prisma.appointmentSlot.count()).toBe(1)

    const created = await t.prisma.appointmentSlot.findFirstOrThrow()
    const createdBody = await admin.get(`/api/v1/admin/slots/${created.id}`).expect(200)
    const end = readString(createdBody.body, 'data', 'endTime')
    const start = readString(createdBody.body, 'data', 'startTime')
    const after = await createViaApi({ date, startTime: end, endTime: '12:00', serviceIds: [service.id] })
    expect(after.status).toBe(201)
    const before = await createViaApi({ date, startTime: '08:00', endTime: start, serviceIds: [service.id] })
    expect(before.status).toBe(201)
    expect(readPath(before.body, 'data')).toMatchObject({ capacity: 1, isOpen: true, activeCount: 0, timeLocked: false })
  })

  it('新增驗證：結束需晚於開始、服務必須存在、不能建在過去', async () => {
    const service = await createService(t.prisma)
    const reversed = await createViaApi({ date: futureDate(2), startTime: '10:00', endTime: '09:00', serviceIds: [service.id] })
    expect(readPath(reversed.body, 'error', 'fieldErrors', 'endTime')).toBeDefined()
    const unknown = await createViaApi({
      date: futureDate(2),
      startTime: '09:00',
      endTime: '10:00',
      serviceIds: ['00000000-0000-4000-8000-000000000000'],
    })
    expect(readPath(unknown.body, 'error', 'fieldErrors', 'serviceIds')).toBeDefined()
    const past = await createViaApi({ date: futureDate(-1), startTime: '09:00', endTime: '10:00', serviceIds: [service.id] })
    expect(readPath(past.body, 'error', 'fieldErrors', 'startTime')).toBeDefined()
    const badTime = await createViaApi({ date: '2026-02-30', startTime: '9:00', endTime: '25:00', serviceIds: [] })
    expect(Object.keys(Object(readPath(badTime.body, 'error', 'fieldErrors'))).sort()).toEqual(
      ['date', 'endTime', 'serviceIds', 'startTime'].sort(),
    )
  })

  it('S02：與申請同時下調容量，結果符合鎖定規則（有效數不超過容量）', async () => {
    const service = await createService(t.prisma)
    for (let round = 0; round < 5; round += 1) {
      const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 2, date: futureDate(6 + round) })
      await insertAppointment(t.prisma, { serviceId: service.id, slotId })
      const [patched, applied] = await Promise.all([
        admin.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 1, capacity: 1 }),
        apply(t, { serviceId: service.id, slotId, participantName: `申請人${round}` }),
      ])
      const slot = await t.prisma.appointmentSlot.findUniqueOrThrow({ where: { id: slotId } })
      const active = await activeCount(t.prisma, slotId)
      expect(active).toBeLessThanOrEqual(slot.capacity)
      if (patched.status === 200) {
        expect(slot.capacity).toBe(1)
        expect(errorCode(applied.body)).toBe('SLOT_FULL')
      } else {
        expect(applied.status).toBe(201)
        expect(readPath(patched.body, 'error', 'fieldErrors', 'capacity')).toEqual([expect.stringContaining('2')])
      }
    }
  })

  it('S02：與申請同時關閉時段，既有預約保留且可查', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 3 })
    const existing = await insertAppointment(t.prisma, { serviceId: service.id, slotId })
    const [closed, applied] = await Promise.all([
      admin.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 1, isOpen: false }),
      apply(t, { serviceId: service.id, slotId }),
    ])
    expect(closed.status).toBe(200)
    expect([201, 409]).toContain(applied.status)
    if (applied.status === 409) expect(errorCode(applied.body)).toBe('SLOT_CLOSED')

    const after = await apply(t, { serviceId: service.id, slotId, participantName: '關閉後' })
    expect(errorCode(after.body)).toBe('SLOT_CLOSED')
    const detail = await admin.get(`/api/v1/admin/appointments/${existing}`).expect(200)
    expect(readPath(detail.body, 'data', 'status')).toBe('PENDING')
    const slot = await admin.get(`/api/v1/admin/slots/${slotId}`).expect(200)
    expect(readPath(slot.body, 'data', 'isOpen')).toBe(false)
    expect(readPath(slot.body, 'data', 'activeAppointments', '0', 'id')).toBe(existing)
  })

  it('S03：特殊日服務只出現在加入該服務的時段；台北跨日邊界正確', async () => {
    const regular = await createService(t.prisma)
    const special = await createService(t.prisma, { specialDateOnly: true })
    const date = futureDate(3)
    const previous = futureDate(2)
    // 台北 00:30（UTC 前一天 16:30）
    const earlyMorning = await createSlot(t.prisma, { serviceIds: [special.id, regular.id], date, startTime: '00:30', endTime: '01:30' })
    // 台北 23:00（UTC 當天 15:00）
    const lateNight = await createSlot(t.prisma, { serviceIds: [regular.id], date: previous, startTime: '23:00', endTime: '23:59' })

    const specialSlots = await t.http().get('/api/v1/slots').query({ serviceId: special.id }).expect(200)
    expect(readPath(specialSlots.body, 'data', 'slots')).toEqual([expect.objectContaining({ id: earlyMorning, date, startTime: '00:30' })])

    const onDate = await t.http().get('/api/v1/slots').query({ serviceId: regular.id, from: date, to: date }).expect(200)
    expect(readPath(onDate.body, 'data', 'slots')).toEqual([expect.objectContaining({ id: earlyMorning })])
    const onPrevious = await t.http().get('/api/v1/slots').query({ serviceId: regular.id, from: previous, to: previous }).expect(200)
    expect(readPath(onPrevious.body, 'data', 'slots')).toEqual([expect.objectContaining({ id: lateNight, date: previous })])

    const adminList = await admin.get('/api/v1/admin/slots').query({ from: date, to: date }).expect(200)
    expect(readPath(adminList.body, 'data')).toEqual([expect.objectContaining({ id: earlyMorning, date })])
    const adminFiltered = await admin.get('/api/v1/admin/slots').query({ from: previous, to: date, serviceId: special.id }).expect(200)
    expect(readPath(adminFiltered.body, 'data')).toEqual([expect.objectContaining({ id: earlyMorning })])

    // 窗口邊界：只開放到後天時，第 3 天的時段不出現也不能申請
    await publishSiteSettings(t.prisma, { startOffsetDays: 1, days: 2 })
    const windowed = await t.http().get('/api/v1/slots').query({ serviceId: regular.id }).expect(200)
    expect(readPath(windowed.body, 'data', 'window')).toEqual({ from: futureDate(1), to: previous })
    expect(readPath(windowed.body, 'data', 'slots')).toEqual([expect.objectContaining({ id: lateNight })])
    const outside = await apply(t, { serviceId: regular.id, slotId: earlyMorning })
    expect(errorCode(outside.body)).toBe('SLOT_CLOSED')
  })

  it('修改限制：有預約紀錄後起訖固定、容量不低於有效數、移除服務前列出有效預約', async () => {
    const a = await createService(t.prisma)
    const b = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [a.id, b.id], capacity: 3 })

    // 尚無預約：可以改時間
    const moved = await admin.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 1, startTime: '08:00' }).expect(200)
    expect(readPath(moved.body, 'data', 'startTime')).toBe('08:00')

    const first = await apply(t, { serviceId: a.id, slotId, participantName: '甲' })
    await apply(t, { serviceId: a.id, slotId, participantName: '乙' })
    const reference = readString(first.body, 'data', 'reference')

    const locked = await admin.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 2, endTime: '11:00' })
    expect(readPath(locked.body, 'error', 'fieldErrors', 'startTime')).toBeDefined()

    const lowCapacity = await admin.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 2, capacity: 1 })
    expect(readPath(lowCapacity.body, 'error', 'fieldErrors', 'capacity')).toEqual([expect.stringContaining('2')])

    const detail = await admin.get(`/api/v1/admin/slots/${slotId}`).expect(200)
    expect(readPath(detail.body, 'data')).toMatchObject({ activeCount: 2, remaining: 1, appointmentCount: 2, timeLocked: true })

    const removeA = await admin.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 2, serviceIds: [b.id] })
    expect(errorCode(removeA.body)).toBe('VALIDATION_ERROR')
    expect(JSON.stringify(readPath(removeA.body, 'error', 'fieldErrors', 'serviceIds'))).toContain(reference)

    const removeB = await admin.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 2, serviceIds: [a.id], capacity: 2 }).expect(200)
    expect(readPath(removeB.body, 'data', 'services')).toEqual([expect.objectContaining({ id: a.id })])
    expect(readPath(removeB.body, 'data', 'version')).toBe(3)

    const stale = await admin.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 2, isOpen: false })
    expect(errorCode(stale.body)).toBe('EDIT_CONFLICT')

    const audits = await t.prisma.auditLog.findMany({ where: { resourceId: slotId }, orderBy: { createdAt: 'asc' } })
    expect(audits.map((audit) => audit.action)).toEqual(['slot.updated', 'slot.updated'])
    expect(audits[1]?.changes).toMatchObject({ capacity: { from: 3, to: 2 }, serviceIds: { to: [a.id] } })
  })

  it('詳細頁最後更新者：建立者、修改者、複製建立者；初始化資料建立的時段為 null', async () => {
    const service = await createService(t.prisma)
    const creator = await createAdminUser(t.prisma, { displayName: '建立者' })
    const editor = await createAdminUser(t.prisma, { displayName: '修改者' })
    const creatorAgent = (await loginAs(t, creator)).agent
    const editorAgent = (await loginAs(t, editor)).agent
    const creatorRef = { id: creator.id, displayName: '建立者' }
    const editorRef = { id: editor.id, displayName: '修改者' }

    const created = await creatorAgent
      .post('/api/v1/admin/slots')
      .send({ date: futureDate(3), startTime: '09:00', endTime: '10:00', serviceIds: [service.id] })
      .expect(201)
    expect(readPath(created.body, 'data', 'updatedBy')).toEqual(creatorRef)
    const slotId = readString(created.body, 'data', 'id')

    const updated = await editorAgent.patch(`/api/v1/admin/slots/${slotId}`).send({ expectedVersion: 1, capacity: 2 }).expect(200)
    expect(readPath(updated.body, 'data', 'updatedBy')).toEqual(editorRef)
    const detail = await creatorAgent.get(`/api/v1/admin/slots/${slotId}`).expect(200)
    expect(readPath(detail.body, 'data', 'updatedBy')).toEqual(editorRef)

    // 複製沒有逐筆稽核紀錄，以 created_by 為準
    const copied = await editorAgent
      .post('/api/v1/admin/slots/copy')
      .send({ sourceSlotIds: [slotId], targetDates: [futureDate(4)], dryRun: false })
      .expect(200)
    const copiedId = readString(copied.body, 'data', 'items', '0', 'createdSlotId')
    const copiedDetail = await creatorAgent.get(`/api/v1/admin/slots/${copiedId}`).expect(200)
    expect(readPath(copiedDetail.body, 'data', 'updatedBy')).toEqual(editorRef)

    const seeded = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(5) })
    const seededDetail = await creatorAgent.get(`/api/v1/admin/slots/${seeded}`).expect(200)
    expect(readPath(seededDetail.body, 'data', 'updatedBy')).toBeNull()
  })

  it('改期離開後時段仍視為有預約紀錄，起訖時間固定', async () => {
    const service = await createService(t.prisma)
    const source = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '09:00', endTime: '10:00' })
    const target = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '10:00', endTime: '11:00' })
    const id = await insertAppointment(t.prisma, { serviceId: service.id, slotId: source })
    await admin.patch(`/api/v1/admin/appointments/${id}/reschedule`).send({ expectedVersion: 1, serviceId: service.id, slotId: target, reason: '改時間' }).expect(200)
    const locked = await admin.patch(`/api/v1/admin/slots/${source}`).send({ expectedVersion: 1, startTime: '08:00' })
    expect(readPath(locked.body, 'error', 'fieldErrors', 'startTime')).toBeDefined()
  })

  it('複製：dryRun 預覽並逐項回報衝突；實際執行只建立沒有衝突的項目，不複製預約', async () => {
    const service = await createService(t.prisma)
    const sourceDate = futureDate(2)
    const morning = await createSlot(t.prisma, { serviceIds: [service.id], date: sourceDate, startTime: '09:00', endTime: '10:00', capacity: 2 })
    const afternoon = await createSlot(t.prisma, { serviceIds: [service.id], date: sourceDate, startTime: '14:00', endTime: '15:00' })
    await t.prisma.appointmentSlot.update({ where: { id: morning }, data: { internalNote: '需兩位接待' } })
    await insertAppointment(t.prisma, { serviceId: service.id, slotId: morning })
    // 目標日已有 09:30–10:30，與複製過去的 09:00–10:00 重疊
    const blocker = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(4), startTime: '09:30', endTime: '10:30' })

    const body = { sourceSlotIds: [morning, afternoon], targetDates: [futureDate(3), futureDate(4), futureDate(-1)] }
    const preview = await admin.post('/api/v1/admin/slots/copy').send({ ...body, dryRun: true }).expect(200)
    expect(readPath(preview.body, 'data')).toMatchObject({ dryRun: true, okCount: 3, failedCount: 3 })
    const items = readPath(preview.body, 'data', 'items')
    expect(items).toEqual([
      expect.objectContaining({ targetDate: futureDate(-1), status: 'INVALID' }),
      expect.objectContaining({ targetDate: futureDate(-1), status: 'INVALID' }),
      expect.objectContaining({ targetDate: futureDate(3), startTime: '09:00', status: 'READY' }),
      expect.objectContaining({ targetDate: futureDate(3), startTime: '14:00', status: 'READY' }),
      expect.objectContaining({ targetDate: futureDate(4), startTime: '09:00', status: 'CONFLICT', conflictSlotIds: [blocker] }),
      expect.objectContaining({ targetDate: futureDate(4), startTime: '14:00', status: 'READY' }),
    ])
    expect(await t.prisma.appointmentSlot.count()).toBe(3)

    const executed = await admin.post('/api/v1/admin/slots/copy').send({ ...body, dryRun: false }).expect(200)
    expect(readPath(executed.body, 'data')).toMatchObject({ dryRun: false, okCount: 3, failedCount: 3 })
    expect(await t.prisma.appointmentSlot.count()).toBe(6)
    expect(await t.prisma.appointment.count()).toBe(1)
    const copied = await t.prisma.appointmentSlot.findFirstOrThrow({
      where: { internalNote: '需兩位接待', id: { not: morning } },
      include: { slotServices: true },
    })
    expect(copied).toMatchObject({ capacity: 2, isOpen: true })
    expect(copied.slotServices.map((item) => item.serviceId)).toEqual([service.id])
    expect(await t.prisma.auditLog.count({ where: { action: 'slot.copied' } })).toBe(1)

    // 再執行一次：全部衝突或無效
    const repeated = await admin.post('/api/v1/admin/slots/copy').send({ ...body, dryRun: false }).expect(200)
    expect(readPath(repeated.body, 'data', 'okCount')).toBe(0)
  })

  it('後台列表：日期區間必填且有上限', async () => {
    const missing = await admin.get('/api/v1/admin/slots')
    expect(errorCode(missing.body)).toBe('VALIDATION_ERROR')
    const tooLong = await admin.get('/api/v1/admin/slots').query({ from: futureDate(0), to: futureDate(100) })
    expect(readPath(tooLong.body, 'error', 'fieldErrors', 'to')).toBeDefined()
    const unauthenticated = await t.http().get('/api/v1/admin/slots').query({ from: futureDate(0), to: futureDate(1) })
    expect(unauthenticated.status).toBe(401)
  })
})
