import { randomUUID } from 'node:crypto'
import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addDays } from '../../src/common/time/taipei-time'
import { CSRF_HEADER } from '../../src/modules/auth/auth.constants'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import {
  anonymousAgent,
  createSchedule,
  type EndpointCall,
  fieldErrorKeys,
  isoAt,
  MISSING_ID,
  pluck,
  SCHEDULES_PATH,
  sendCall,
  SLOTS_PATH,
} from './calendar-fixtures'
import { createService, createSlot, futureDate, insertAppointment } from './fixtures'

// 時段行事曆的時段操作：內部行程擋住時段、刪除時段（單筆／多筆）、快速排一天（批次建立）

const SLOT_IN_USE_MESSAGE = '此時段有預約紀錄，不能刪除；可以改為關閉'
const BATCH_SIBLING_MESSAGE = '與本次建立的其他時段重疊'
const END_NOT_AFTER_START_MESSAGE = '結束時間必須晚於開始時間'
const PAST_MESSAGE = '時間已過，不能建立'

describe('時段行事曆：時段操作', () => {
  let t: TestApp
  let admin: TestAgent
  let adminId: string

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    const user = await createAdminUser(t.prisma)
    adminId = user.id
    admin = (await loginAs(t, user)).agent
  })

  function createSlotViaApi(body: Record<string, unknown>) {
    return admin.post(SLOTS_PATH).send(body)
  }

  function patchSlot(id: string, body: Record<string, unknown>) {
    return admin.patch(`${SLOTS_PATH}/${id}`).send(body)
  }

  function deleteSlot(id: string, expectedVersion?: number) {
    const query = expectedVersion === undefined ? {} : { expectedVersion }
    return admin.delete(`${SLOTS_PATH}/${id}`).query(query)
  }

  function bulkDelete(slotIds: unknown) {
    return admin.post(`${SLOTS_PATH}/bulk-delete`).send({ slotIds })
  }

  function batch(body: Record<string, unknown>) {
    return admin.post(`${SLOTS_PATH}/batch`).send(body)
  }

  async function slotIdsOn(date: string): Promise<string[]> {
    const slots = await t.prisma.appointmentSlot.findMany({
      where: { startsAt: { gte: new Date(isoAt(date, '00:00')), lt: new Date(isoAt(addDays(date, 1), '00:00')) } },
      orderBy: { startsAt: 'asc' },
      select: { id: true },
    })
    return slots.map((slot) => slot.id)
  }

  // 預約改期離開：原時段不再有 hold，只剩 appointment_logs 的 from 參照
  async function rescheduledAway(serviceId: string, from: string, to: string): Promise<void> {
    const id = await insertAppointment(t.prisma, { serviceId, slotId: from })
    await admin
      .patch(`/api/v1/admin/appointments/${id}/reschedule`)
      .send({ expectedVersion: 1, serviceId, slotId: to, reason: '改時間' })
      .expect(200)
    expect(await t.prisma.appointmentSlotHold.count({ where: { slotId: from } })).toBe(0)
  }

  describe('內部行程擋住時段', () => {
    it('新增時段與計時行程重疊回 409 SLOT_BLOCKED（訊息含標題與時間）；前後相接、其他日期可以建立', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(5)
      await createSchedule(t.prisma, { date, title: '法會準備', startTime: '10:00', endTime: '12:00' })
      const message = '這段時間有內部行程：法會準備 10:00–12:00'

      for (const [startTime, endTime] of [
        ['11:00', '11:30'],
        ['09:30', '10:30'],
        ['11:30', '12:30'],
        ['09:00', '13:00'],
        ['10:00', '12:00'],
      ]) {
        const response = await createSlotViaApi({ date, startTime, endTime, serviceIds: [service.id] })
        expect(response.status, `${startTime}–${endTime}`).toBe(409)
        expect(errorCode(response.body)).toBe('SLOT_BLOCKED')
        expect(readPath(response.body, 'error', 'message')).toBe(message)
        expect(readPath(response.body, 'error', 'fieldErrors', 'startTime')).toEqual([message])
      }
      expect(await t.prisma.appointmentSlot.count()).toBe(0)

      await createSlotViaApi({ date, startTime: '09:00', endTime: '10:00', serviceIds: [service.id] }).expect(201)
      await createSlotViaApi({ date, startTime: '12:00', endTime: '13:00', serviceIds: [service.id] }).expect(201)
      await createSlotViaApi({ date: addDays(date, 1), startTime: '10:00', endTime: '12:00', serviceIds: [service.id] }).expect(201)
      expect(await t.prisma.appointmentSlot.count()).toBe(3)
    })

    it('整天行程擋住整個台北日；前一天深夜與隔天凌晨可以建立', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(6)
      await createSchedule(t.prisma, { date, title: '大掃除' })
      const message = '這段時間有內部行程：大掃除 整天'

      for (const [startTime, endTime] of [
        ['00:00', '00:30'],
        ['12:00', '13:00'],
        ['23:00', '23:59'],
      ]) {
        const response = await createSlotViaApi({ date, startTime, endTime, serviceIds: [service.id] })
        expect(response.status, `${startTime}–${endTime}`).toBe(409)
        expect(errorCode(response.body)).toBe('SLOT_BLOCKED')
        expect(readPath(response.body, 'error', 'message')).toBe(message)
        expect(readPath(response.body, 'error', 'fieldErrors', 'startTime')).toEqual([message])
      }

      await createSlotViaApi({ date: addDays(date, -1), startTime: '23:00', endTime: '23:59', serviceIds: [service.id] }).expect(201)
      await createSlotViaApi({ date: addDays(date, 1), startTime: '00:00', endTime: '01:00', serviceIds: [service.id] }).expect(201)
      expect(await slotIdsOn(date)).toEqual([])
    })

    it('行程可以建在既有時段上，既有時段不受影響；與時段重疊時先回報 SLOT_OVERLAP', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(4)
      const existing = await createSlot(t.prisma, { date, startTime: '10:00', endTime: '11:00', serviceIds: [service.id] })

      const created = await admin
        .post(SCHEDULES_PATH)
        .send({ title: '開會', date, allDay: false, startTime: '13:00', endTime: '14:00' })
        .expect(201)
      const scheduleId = readString(created.body, 'data', 'id')
      // 把行程改到既有時段上：允許
      await admin.patch(`${SCHEDULES_PATH}/${scheduleId}`).send({ expectedVersion: 1, startTime: '10:00', endTime: '12:00' }).expect(200)
      // 也可以直接新增蓋住既有時段的行程
      await admin.post(SCHEDULES_PATH).send({ title: '全天活動', date: addDays(date, 1), allDay: true }).expect(201)

      const slot = await t.prisma.appointmentSlot.findUniqueOrThrow({ where: { id: existing } })
      expect(slot).toMatchObject({ isOpen: true, version: 1, capacity: 1 })
      const detail = await admin.get(`${SLOTS_PATH}/${existing}`).expect(200)
      expect(readPath(detail.body, 'data')).toMatchObject({ isOpen: true, version: 1 })

      const overlap = await createSlotViaApi({ date, startTime: '10:30', endTime: '11:30', serviceIds: [service.id] })
      expect(overlap.status).toBe(409)
      expect(errorCode(overlap.body)).toBe('SLOT_OVERLAP')

      const blocked = await createSlotViaApi({ date, startTime: '11:00', endTime: '11:30', serviceIds: [service.id] })
      expect(blocked.status).toBe(409)
      expect(errorCode(blocked.body)).toBe('SLOT_BLOCKED')
      expect(readPath(blocked.body, 'error', 'message')).toBe('這段時間有內部行程：開會 10:00–12:00')
    })

    it('修改時段：移進行程時間回 SLOT_BLOCKED 且資料不變；已與行程重疊的時段仍可改名額、開關、服務、說明', async () => {
      const a = await createService(t.prisma)
      const b = await createService(t.prisma)
      const date = futureDate(5)
      const otherDate = futureDate(6)
      await createSchedule(t.prisma, { date, title: '開會', startTime: '10:00', endTime: '12:00' })
      await createSchedule(t.prisma, { date: otherDate, title: '休館' })
      const free = await createSlot(t.prisma, { date, startTime: '08:00', endTime: '09:00', serviceIds: [a.id] })
      // 行程建立前就存在、與行程重疊的時段
      const overlapping = await createSlot(t.prisma, { date, startTime: '11:00', endTime: '12:00', serviceIds: [a.id] })

      const intoTimed = await patchSlot(free, { expectedVersion: 1, startTime: '09:30', endTime: '10:30' })
      expect(intoTimed.status).toBe(409)
      expect(errorCode(intoTimed.body)).toBe('SLOT_BLOCKED')
      expect(readPath(intoTimed.body, 'error', 'message')).toBe('這段時間有內部行程：開會 10:00–12:00')
      expect(readPath(intoTimed.body, 'error', 'fieldErrors', 'startTime')).toEqual(['這段時間有內部行程：開會 10:00–12:00'])

      const intoAllDay = await patchSlot(free, { expectedVersion: 1, date: otherDate })
      expect(intoAllDay.status).toBe(409)
      expect(errorCode(intoAllDay.body)).toBe('SLOT_BLOCKED')
      expect(readPath(intoAllDay.body, 'error', 'message')).toBe('這段時間有內部行程：休館 整天')

      const unchanged = await t.prisma.appointmentSlot.findUniqueOrThrow({ where: { id: free } })
      expect(unchanged.version).toBe(1)
      expect(unchanged.startsAt.toISOString()).toBe(isoAt(date, '08:00'))
      expect(await t.prisma.auditLog.count({ where: { resourceId: free } })).toBe(0)

      // 相接可以
      const touching = await patchSlot(free, { expectedVersion: 1, startTime: '09:00', endTime: '10:00' })
      expect(touching.status).toBe(200)
      expect(readPath(touching.body, 'data')).toMatchObject({ startTime: '09:00', endTime: '10:00', version: 2 })

      // 已重疊的時段：其他欄位照常可改
      await patchSlot(overlapping, { expectedVersion: 1, capacity: 3 }).expect(200)
      await patchSlot(overlapping, { expectedVersion: 2, isOpen: false }).expect(200)
      const updated = await patchSlot(overlapping, { expectedVersion: 3, serviceIds: [a.id, b.id], internalNote: '照常' })
      expect(updated.status).toBe(200)
      expect(readPath(updated.body, 'data')).toMatchObject({ capacity: 3, isOpen: false, internalNote: '照常', version: 4 })
    })

    it('複製：與內部行程重疊的項目回 CONFLICT 並附 conflictScheduleIds；預覽與執行結果相同', async () => {
      const service = await createService(t.prisma)
      const sourceDate = futureDate(2)
      const morning = await createSlot(t.prisma, { date: sourceDate, startTime: '09:00', endTime: '10:00', serviceIds: [service.id] })
      const afternoon = await createSlot(t.prisma, { date: sourceDate, startTime: '14:00', endTime: '15:00', serviceIds: [service.id] })
      const allDayDate = futureDate(3)
      const timedDate = futureDate(4)
      const allDay = await createSchedule(t.prisma, { date: allDayDate, title: '大掃除' })
      const timed = await createSchedule(t.prisma, { date: timedDate, title: '開會', startTime: '14:30', endTime: '15:30' })
      // 相接不算重疊
      await createSchedule(t.prisma, { date: timedDate, title: '早課', startTime: '08:00', endTime: '09:00' })

      const body = { sourceSlotIds: [morning, afternoon], targetDates: [allDayDate, timedDate] }
      for (const dryRun of [true, false]) {
        const response = await admin.post(`${SLOTS_PATH}/copy`).send({ ...body, dryRun }).expect(200)
        expect(readPath(response.body, 'data')).toMatchObject({ dryRun, okCount: 1, failedCount: 3 })
        expect(readPath(response.body, 'data', 'items')).toEqual([
          expect.objectContaining({
            targetDate: allDayDate,
            startTime: '09:00',
            status: 'CONFLICT',
            message: '與內部行程重疊：大掃除 整天',
            conflictSlotIds: [],
            conflictScheduleIds: [allDay],
            createdSlotId: null,
          }),
          expect.objectContaining({
            targetDate: allDayDate,
            startTime: '14:00',
            status: 'CONFLICT',
            message: '與內部行程重疊：大掃除 整天',
            conflictScheduleIds: [allDay],
          }),
          expect.objectContaining({
            targetDate: timedDate,
            startTime: '09:00',
            status: dryRun ? 'READY' : 'CREATED',
            conflictScheduleIds: [],
          }),
          expect.objectContaining({
            targetDate: timedDate,
            startTime: '14:00',
            status: 'CONFLICT',
            message: '與內部行程重疊：開會 14:30–15:30',
            conflictSlotIds: [],
            conflictScheduleIds: [timed],
            createdSlotId: null,
          }),
        ])
      }
      expect(await slotIdsOn(allDayDate)).toEqual([])
      expect(await slotIdsOn(timedDate)).toHaveLength(1)
    })

    it('複製：沒有行程時 conflictScheduleIds 為空陣列', async () => {
      const service = await createService(t.prisma)
      const source = await createSlot(t.prisma, { date: futureDate(2), serviceIds: [service.id] })
      const response = await admin
        .post(`${SLOTS_PATH}/copy`)
        .send({ sourceSlotIds: [source], targetDates: [futureDate(3)], dryRun: true })
        .expect(200)
      expect(readPath(response.body, 'data', 'items')).toEqual([expect.objectContaining({ status: 'READY', conflictScheduleIds: [] })])
    })
  })

  describe('刪除時段', () => {
    it('deletable：完全沒有預約紀錄才為 true（列表與詳細都回傳）', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(5)
      const fresh = await createSlot(t.prisma, { date, startTime: '08:00', endTime: '09:00', serviceIds: [service.id] })
      const booked = await createSlot(t.prisma, { date, startTime: '09:00', endTime: '10:00', serviceIds: [service.id] })
      const cancelled = await createSlot(t.prisma, { date, startTime: '10:00', endTime: '11:00', serviceIds: [service.id] })
      const movedFrom = await createSlot(t.prisma, { date, startTime: '11:00', endTime: '12:00', serviceIds: [service.id] })
      const movedTo = await createSlot(t.prisma, { date, startTime: '12:00', endTime: '13:00', serviceIds: [service.id] })
      await insertAppointment(t.prisma, { serviceId: service.id, slotId: booked })
      await insertAppointment(t.prisma, { serviceId: service.id, slotId: cancelled, status: 'CANCELLED' })
      await rescheduledAway(service.id, movedFrom, movedTo)

      const list = await admin.get(SLOTS_PATH).query({ from: date, to: date }).expect(200)
      expect(pluck(list.body, 'id')).toEqual([fresh, booked, cancelled, movedFrom, movedTo])
      expect(pluck(list.body, 'deletable')).toEqual([true, false, false, false, false])

      const freshDetail = await admin.get(`${SLOTS_PATH}/${fresh}`).expect(200)
      expect(readPath(freshDetail.body, 'data', 'deletable')).toBe(true)
      const movedDetail = await admin.get(`${SLOTS_PATH}/${movedFrom}`).expect(200)
      expect(readPath(movedDetail.body, 'data', 'deletable')).toBe(false)

      // 新增、修改的回應也帶 deletable
      const created = await createSlotViaApi({ date: futureDate(6), startTime: '09:00', endTime: '10:00', serviceIds: [service.id] }).expect(201)
      expect(readPath(created.body, 'data', 'deletable')).toBe(true)
    })

    it('DELETE：204，連同服務設定移除並寫入稽核；版本過期 409 EDIT_CONFLICT；不存在 404', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(4)
      const slotId = await createSlot(t.prisma, { date, startTime: '09:00', endTime: '10:00', capacity: 2, serviceIds: [service.id] })

      const stale = await deleteSlot(slotId, 2)
      expect(stale.status).toBe(409)
      expect(errorCode(stale.body)).toBe('EDIT_CONFLICT')
      const noVersion = await deleteSlot(slotId)
      expect(noVersion.status).toBe(400)
      expect(errorCode(noVersion.body)).toBe('VALIDATION_ERROR')
      expect(await t.prisma.appointmentSlot.count()).toBe(1)

      const deleted = await deleteSlot(slotId, 1)
      expect(deleted.status).toBe(204)
      expect(await t.prisma.appointmentSlot.count()).toBe(0)
      expect(await t.prisma.slotService.count({ where: { slotId } })).toBe(0)

      const again = await deleteSlot(slotId, 1)
      expect(again.status).toBe(404)
      expect(errorCode(again.body)).toBe('NOT_FOUND')
      expect((await deleteSlot(MISSING_ID, 1)).status).toBe(404)
      expect((await deleteSlot('not-a-uuid', 1)).status).toBe(404)
      expect((await admin.get(`${SLOTS_PATH}/${slotId}`)).status).toBe(404)

      const audits = await t.prisma.auditLog.findMany({ where: { resourceId: slotId } })
      expect(audits).toEqual([expect.objectContaining({ action: 'slot.deleted', resourceType: 'appointment_slot', actorId: adminId })])
      expect(audits[0]?.changes).toMatchObject({
        startsAt: { from: isoAt(date, '09:00'), to: null },
        endsAt: { from: isoAt(date, '10:00'), to: null },
        capacity: { from: 2, to: null },
      })
    })

    it('DELETE：修改過的時段用新版本刪除；建立後馬上刪除（復原）可以', async () => {
      const service = await createService(t.prisma)
      const created = await createSlotViaApi({ date: futureDate(3), startTime: '09:00', endTime: '10:00', serviceIds: [service.id] }).expect(201)
      const slotId = readString(created.body, 'data', 'id')
      await patchSlot(slotId, { expectedVersion: 1, capacity: 4 }).expect(200)
      expect((await deleteSlot(slotId, 1)).status).toBe(409)
      expect((await deleteSlot(slotId, 2)).status).toBe(204)
      const actions = await t.prisma.auditLog.findMany({ where: { resourceId: slotId }, orderBy: { createdAt: 'asc' } })
      expect(actions.map((audit) => audit.action)).toEqual(['slot.created', 'slot.updated', 'slot.deleted'])
    })

    it('DELETE：有預約紀錄（有效、已取消、已改期離開）回 409 SLOT_IN_USE，時段保留', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(5)
      const booked = await createSlot(t.prisma, { date, startTime: '09:00', endTime: '10:00', serviceIds: [service.id] })
      const cancelled = await createSlot(t.prisma, { date, startTime: '10:00', endTime: '11:00', serviceIds: [service.id] })
      const movedFrom = await createSlot(t.prisma, { date, startTime: '11:00', endTime: '12:00', serviceIds: [service.id] })
      const movedTo = await createSlot(t.prisma, { date, startTime: '12:00', endTime: '13:00', serviceIds: [service.id] })
      await insertAppointment(t.prisma, { serviceId: service.id, slotId: booked })
      await insertAppointment(t.prisma, { serviceId: service.id, slotId: cancelled, status: 'CANCELLED' })
      await rescheduledAway(service.id, movedFrom, movedTo)

      for (const slotId of [booked, cancelled, movedFrom, movedTo]) {
        const { version } = await t.prisma.appointmentSlot.findUniqueOrThrow({ where: { id: slotId } })
        const response = await deleteSlot(slotId, version)
        expect(response.status, slotId).toBe(409)
        expect(errorCode(response.body)).toBe('SLOT_IN_USE')
        expect(readPath(response.body, 'error', 'message')).toBe(SLOT_IN_USE_MESSAGE)
      }
      expect(await t.prisma.appointmentSlot.count()).toBe(4)
      expect(await t.prisma.auditLog.count({ where: { action: 'slot.deleted' } })).toBe(0)
    })

    it('單一參照也算預約紀錄：只被 log 的 to_slot_id、只被 to_end_slot_id、只有 hold 的時段都不可刪除', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(5)
      // 預約本身建在另一個時段（appointments.slot_id／end_slot_id 都指向 anchor）
      const anchor = await createSlot(t.prisma, { date, startTime: '08:00', endTime: '09:00', serviceIds: [service.id] })
      const appointmentId = await insertAppointment(t.prisma, { serviceId: service.id, slotId: anchor })
      const logTo = await createSlot(t.prisma, { date, startTime: '09:00', endTime: '10:00', serviceIds: [service.id] })
      const logToEnd = await createSlot(t.prisma, { date, startTime: '10:00', endTime: '11:00', serviceIds: [service.id] })
      const heldOnly = await createSlot(t.prisma, { date, startTime: '11:00', endTime: '12:00', serviceIds: [service.id] })
      await t.prisma.appointmentLog.create({ data: { appointmentId, action: 'NOTE_UPDATED', toSlotId: logTo } })
      await t.prisma.appointmentLog.create({ data: { appointmentId, action: 'NOTE_UPDATED', toEndSlotId: logToEnd } })
      await t.prisma.appointmentSlotHold.create({ data: { appointmentId, slotId: heldOnly } })

      // 確認每個時段只有一種參照
      const references = async (slotId: string) => ({
        holds: await t.prisma.appointmentSlotHold.count({ where: { slotId } }),
        logs: await t.prisma.appointmentLog.count({
          where: { OR: [{ fromSlotId: slotId }, { toSlotId: slotId }, { fromEndSlotId: slotId }, { toEndSlotId: slotId }] },
        }),
        appointments: await t.prisma.appointment.count({ where: { OR: [{ slotId }, { endSlotId: slotId }] } }),
      })
      expect(await references(logTo)).toEqual({ holds: 0, logs: 1, appointments: 0 })
      expect(await references(logToEnd)).toEqual({ holds: 0, logs: 1, appointments: 0 })
      expect(await references(heldOnly)).toEqual({ holds: 1, logs: 0, appointments: 0 })

      for (const slotId of [logTo, logToEnd, heldOnly]) {
        const detail = await admin.get(`${SLOTS_PATH}/${slotId}`).expect(200)
        expect(readPath(detail.body, 'data', 'deletable'), slotId).toBe(false)
        const response = await deleteSlot(slotId, 1)
        expect(response.status, slotId).toBe(409)
        expect(errorCode(response.body)).toBe('SLOT_IN_USE')
        expect(readPath(response.body, 'error', 'message')).toBe(SLOT_IN_USE_MESSAGE)
      }
      const list = await admin.get(SLOTS_PATH).query({ from: date, to: date }).expect(200)
      expect(pluck(list.body, 'id')).toEqual([anchor, logTo, logToEnd, heldOnly])
      expect(pluck(list.body, 'deletable')).toEqual([false, false, false, false])
      expect(await t.prisma.appointmentSlot.count()).toBe(4)
    })

    it('bulk-delete：逐筆處理不看版本，回報已刪除與略過原因（NOT_FOUND／IN_USE），寫一筆稽核', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(5)
      const first = await createSlot(t.prisma, { date, startTime: '08:00', endTime: '09:00', serviceIds: [service.id] })
      const booked = await createSlot(t.prisma, { date, startTime: '09:00', endTime: '10:00', serviceIds: [service.id] })
      const edited = await createSlot(t.prisma, { date, startTime: '10:00', endTime: '11:00', serviceIds: [service.id] })
      await t.prisma.appointmentSlot.update({ where: { id: edited }, data: { version: 5 } })
      await insertAppointment(t.prisma, { serviceId: service.id, slotId: booked })
      const missing = randomUUID()

      const response = await bulkDelete([first, booked, missing, edited])
      expect(response.status).toBe(200)
      const deletedIds = readPath(response.body, 'data', 'deletedIds')
      expect(Array.isArray(deletedIds) ? [...deletedIds].sort() : deletedIds).toEqual([first, edited].sort())
      const skipped = readPath(response.body, 'data', 'skipped')
      const skippedById = Array.isArray(skipped)
        ? [...skipped].sort((x: unknown, y: unknown) => String(readPath(x, 'id')).localeCompare(String(readPath(y, 'id'))))
        : skipped
      const expectedSkipped = [
        { id: booked, reason: 'IN_USE', message: SLOT_IN_USE_MESSAGE },
        { id: missing, reason: 'NOT_FOUND', message: '找不到此時段' },
      ].sort((x, y) => x.id.localeCompare(y.id))
      expect(skippedById).toEqual(expectedSkipped)

      expect((await t.prisma.appointmentSlot.findMany({ select: { id: true } })).map((slot) => slot.id)).toEqual([booked])
      expect(await t.prisma.slotService.count({ where: { slotId: { in: [first, edited] } } })).toBe(0)
      const audits = await t.prisma.auditLog.findMany({ where: { action: 'slot.bulk_deleted' } })
      expect(audits).toEqual([expect.objectContaining({ actorId: adminId })])
    })

    it('bulk-delete 驗證：1～500 筆、不可重複、格式須為 uuid', async () => {
      const service = await createService(t.prisma)
      const slotId = await createSlot(t.prisma, { serviceIds: [service.id] })
      const tooMany = Array.from({ length: 501 }, () => randomUUID())
      for (const slotIds of [[], [slotId, slotId], ['not-a-uuid'], tooMany, undefined, 'abc']) {
        const response = await bulkDelete(slotIds)
        expect(response.status, String(JSON.stringify(slotIds)).slice(0, 80)).toBe(400)
        expect(errorCode(response.body)).toBe('VALIDATION_ERROR')
        expect(fieldErrorKeys(response.body)).toContain('slotIds')
      }
      expect(await t.prisma.appointmentSlot.count()).toBe(1)

      // 500 筆是上限，可以送出
      const maxed = await bulkDelete([slotId, ...Array.from({ length: 499 }, () => randomUUID())])
      expect(maxed.status).toBe(200)
      expect(readPath(maxed.body, 'data', 'deletedIds')).toEqual([slotId])
      expect(readPath(maxed.body, 'data', 'skipped')).toHaveLength(499)
    })
  })

  describe('快速排一天（批次建立）', () => {
    // 09:00 READY；09:30 與 09:00 重疊（同批）；10:00 相接 READY；11:00–11:00、12:00–11:30 結束不晚於開始；
    // 13:30 與既有 13:00–14:00 重疊；15:30 與行程 15:00–16:00 重疊；16:30 READY
    const ITEMS = [
      { startTime: '16:30', endTime: '17:00' },
      { startTime: '09:30', endTime: '10:00' },
      { startTime: '13:30', endTime: '14:30' },
      { startTime: '09:00', endTime: '10:00' },
      { startTime: '12:00', endTime: '11:30' },
      { startTime: '15:30', endTime: '16:30' },
      { startTime: '11:00', endTime: '11:00' },
      { startTime: '10:00', endTime: '11:00' },
    ]

    async function setupDay() {
      const service = await createService(t.prisma)
      const date = futureDate(5)
      const existing = await createSlot(t.prisma, { date, startTime: '13:00', endTime: '14:00', serviceIds: [service.id] })
      const schedule = await createSchedule(t.prisma, { date, title: '誦經', startTime: '15:00', endTime: '16:00' })
      return { service, date, existing, schedule }
    }

    it('預覽：逐項回報 READY／CONFLICT／INVALID，依開始時間排序，不寫入資料', async () => {
      const { service, date, existing, schedule } = await setupDay()
      const response = await batch({ date, items: ITEMS, serviceIds: [service.id], dryRun: true })
      expect(response.status).toBe(200)
      expect(readPath(response.body, 'data')).toMatchObject({ dryRun: true, okCount: 3, failedCount: 5 })
      expect(readPath(response.body, 'data', 'items')).toEqual([
        {
          startTime: '09:00',
          endTime: '10:00',
          startsAt: isoAt(date, '09:00'),
          endsAt: isoAt(date, '10:00'),
          status: 'READY',
          message: null,
          conflictSlotIds: [],
          conflictScheduleIds: [],
          createdSlotId: null,
        },
        expect.objectContaining({ startTime: '09:30', endTime: '10:00', status: 'CONFLICT', message: BATCH_SIBLING_MESSAGE, createdSlotId: null }),
        expect.objectContaining({ startTime: '10:00', endTime: '11:00', status: 'READY', message: null }),
        expect.objectContaining({ startTime: '11:00', endTime: '11:00', status: 'INVALID', message: END_NOT_AFTER_START_MESSAGE }),
        expect.objectContaining({ startTime: '12:00', endTime: '11:30', status: 'INVALID', message: END_NOT_AFTER_START_MESSAGE }),
        expect.objectContaining({
          startTime: '13:30',
          endTime: '14:30',
          status: 'CONFLICT',
          message: expect.any(String),
          conflictSlotIds: [existing],
          conflictScheduleIds: [],
        }),
        expect.objectContaining({
          startTime: '15:30',
          endTime: '16:30',
          status: 'CONFLICT',
          message: '與內部行程重疊：誦經 15:00–16:00',
          conflictSlotIds: [],
          conflictScheduleIds: [schedule],
        }),
        expect.objectContaining({ startTime: '16:30', endTime: '17:00', status: 'READY', createdSlotId: null }),
      ])
      expect(await slotIdsOn(date)).toEqual([existing])
      expect(await t.prisma.auditLog.count({ where: { action: 'slot.batch_created' } })).toBe(0)
    })

    it('執行：建立可建立的項目並套用名額、開關、服務、說明；寫一筆稽核；再執行一次全部衝突', async () => {
      const { date, schedule } = await setupDay()
      const a = await createService(t.prisma)
      const b = await createService(t.prisma)
      const body = { date, items: ITEMS, capacity: 3, isOpen: false, serviceIds: [a.id, b.id], internalNote: '  法會加開  ', dryRun: false }
      const response = await batch(body)
      expect(response.status).toBe(200)
      expect(readPath(response.body, 'data')).toMatchObject({ dryRun: false, okCount: 3, failedCount: 5 })
      expect(pluck(response.body, 'status', 'items')).toEqual(['CREATED', 'CONFLICT', 'CREATED', 'INVALID', 'INVALID', 'CONFLICT', 'CONFLICT', 'CREATED'])
      expect(pluck(response.body, 'startTime', 'items')).toEqual(['09:00', '09:30', '10:00', '11:00', '12:00', '13:30', '15:30', '16:30'])
      expect(readPath(response.body, 'data', 'items', '1', 'message')).toBe(BATCH_SIBLING_MESSAGE)
      expect(readPath(response.body, 'data', 'items', '6', 'conflictScheduleIds')).toEqual([schedule])

      const createdIds = pluck(response.body, 'createdSlotId', 'items').filter((id): id is string => typeof id === 'string')
      expect(createdIds).toHaveLength(3)
      const slots = await t.prisma.appointmentSlot.findMany({
        where: { id: { in: createdIds } },
        include: { slotServices: true },
        orderBy: { startsAt: 'asc' },
      })
      expect(slots.map((slot) => slot.id)).toEqual(createdIds)
      expect(slots.map((slot) => [slot.startsAt.toISOString(), slot.endsAt.toISOString()])).toEqual([
        [isoAt(date, '09:00'), isoAt(date, '10:00')],
        [isoAt(date, '10:00'), isoAt(date, '11:00')],
        [isoAt(date, '16:30'), isoAt(date, '17:00')],
      ])
      for (const slot of slots) {
        expect(slot).toMatchObject({ capacity: 3, isOpen: false, internalNote: '法會加開', createdById: adminId, version: 1 })
        expect(slot.slotServices.map((item) => item.serviceId).sort()).toEqual([a.id, b.id].sort())
      }
      expect(await slotIdsOn(date)).toHaveLength(4)

      const audits = await t.prisma.auditLog.findMany({ where: { action: 'slot.batch_created' } })
      expect(audits).toEqual([expect.objectContaining({ actorId: adminId, resourceType: 'appointment_slot' })])
      expect(audits[0]?.changes).toMatchObject({ date, failedCount: 5 })
      const loggedIds = readPath(audits[0]?.changes, 'createdSlotIds')
      expect(Array.isArray(loggedIds) ? [...loggedIds].sort() : loggedIds).toEqual([...createdIds].sort())

      // 建立的時段可在詳細頁查到，且可刪除（復原）
      const detail = await admin.get(`${SLOTS_PATH}/${createdIds[0] ?? ''}`).expect(200)
      expect(readPath(detail.body, 'data')).toMatchObject({ capacity: 3, isOpen: false, deletable: true })

      const repeated = await batch(body)
      expect(repeated.status).toBe(200)
      expect(readPath(repeated.body, 'data')).toMatchObject({ okCount: 0, failedCount: 8 })
      expect(await slotIdsOn(date)).toHaveLength(4)
    })

    it('預設名額 1、開放、說明空白存 null', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(3)
      const response = await batch({
        date,
        items: [{ startTime: '09:00', endTime: '09:30' }],
        serviceIds: [service.id],
        internalNote: '   ',
        dryRun: false,
      })
      expect(response.status).toBe(200)
      const id = readString(response.body, 'data', 'items', '0', 'createdSlotId')
      const slot = await t.prisma.appointmentSlot.findUniqueOrThrow({ where: { id } })
      expect(slot).toMatchObject({ capacity: 1, isOpen: true, internalNote: null })
    })

    it('過去的日期：全部 INVALID，不建立', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(-1)
      const items = [
        { startTime: '09:00', endTime: '10:00' },
        { startTime: '10:00', endTime: '11:00' },
      ]
      for (const dryRun of [true, false]) {
        const response = await batch({ date, items, serviceIds: [service.id], dryRun })
        expect(response.status).toBe(200)
        expect(readPath(response.body, 'data')).toMatchObject({ dryRun, okCount: 0, failedCount: 2 })
        expect(readPath(response.body, 'data', 'items')).toEqual([
          expect.objectContaining({ startTime: '09:00', status: 'INVALID', message: PAST_MESSAGE, createdSlotId: null }),
          expect.objectContaining({ startTime: '10:00', status: 'INVALID', message: PAST_MESSAGE, createdSlotId: null }),
        ])
      }
      expect(await t.prisma.appointmentSlot.count()).toBe(0)
    })

    it('整天行程：該日所有項目 CONFLICT', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(4)
      const schedule = await createSchedule(t.prisma, { date, title: '休館' })
      const response = await batch({
        date,
        items: [
          { startTime: '00:00', endTime: '01:00' },
          { startTime: '23:00', endTime: '23:59' },
        ],
        serviceIds: [service.id],
        dryRun: false,
      })
      expect(response.status).toBe(200)
      expect(readPath(response.body, 'data')).toMatchObject({ okCount: 0, failedCount: 2 })
      expect(readPath(response.body, 'data', 'items')).toEqual([
        expect.objectContaining({ status: 'CONFLICT', message: '與內部行程重疊：休館 整天', conflictScheduleIds: [schedule] }),
        expect.objectContaining({ status: 'CONFLICT', message: '與內部行程重疊：休館 整天', conflictScheduleIds: [schedule] }),
      ])
      expect(await t.prisma.appointmentSlot.count()).toBe(0)
    })

    it('驗證：服務不存在 400 fieldErrors.serviceIds；items 1～96 筆、時間格式、名額、dryRun 必填', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(3)
      const item = { startTime: '09:00', endTime: '10:00' }
      const valid = { date, items: [item], serviceIds: [service.id], dryRun: true }

      for (const dryRun of [true, false]) {
        const unknown = await batch({ ...valid, serviceIds: [service.id, MISSING_ID], dryRun })
        expect(unknown.status).toBe(400)
        expect(errorCode(unknown.body)).toBe('VALIDATION_ERROR')
        expect(fieldErrorKeys(unknown.body)).toContain('serviceIds')
      }

      const manyItems = Array.from({ length: 97 }, () => ({ ...item }))
      const invalidBodies: Array<[Record<string, unknown>, string]> = [
        [{ ...valid, items: [] }, 'items'],
        [{ ...valid, items: manyItems }, 'items'],
        [{ ...valid, serviceIds: [] }, 'serviceIds'],
        [{ ...valid, serviceIds: [service.id, service.id] }, 'serviceIds'],
        [{ ...valid, capacity: 0 }, 'capacity'],
        [{ ...valid, capacity: 100 }, 'capacity'],
        [{ ...valid, internalNote: '字'.repeat(501) }, 'internalNote'],
        [{ ...valid, date: '2026-02-30' }, 'date'],
        [{ date, items: [item], serviceIds: [service.id] }, 'dryRun'],
      ]
      for (const [body, field] of invalidBodies) {
        const response = await batch(body)
        expect(response.status, field).toBe(400)
        expect(errorCode(response.body)).toBe('VALIDATION_ERROR')
        expect(fieldErrorKeys(response.body), field).toContain(field)
      }

      // 項目內的時間格式錯誤或缺欄位：400，錯誤放在 fieldErrors.items 底下（巢狀）
      for (const items of [[{ startTime: '9:00', endTime: '10:00' }], [{ startTime: '09:00' }], ['09:00']]) {
        const response = await batch({ ...valid, items })
        expect(response.status, JSON.stringify(items)).toBe(400)
        expect(errorCode(response.body)).toBe('VALIDATION_ERROR')
        expect(fieldErrorKeys(response.body), JSON.stringify(items)).toContain('items')
      }
      expect(await t.prisma.appointmentSlot.count()).toBe(0)

      // 96 筆是上限
      const maxItems = Array.from({ length: 96 }, (_, index) => {
        const start = index * 15
        const end = start + 15
        const clock = (minutes: number) =>
          `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
        return { startTime: clock(start), endTime: end >= 24 * 60 ? '23:59' : clock(end) }
      })
      const maxed = await batch({ ...valid, date: futureDate(4), items: maxItems })
      expect(maxed.status).toBe(200)
      expect(readPath(maxed.body, 'data', 'items')).toHaveLength(96)
      expect(readPath(maxed.body, 'data', 'okCount')).toBe(96)
    })

    it('同時執行同一批：每個時間只建立一次，重疊的項目回 CONFLICT 而不是 500', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(6)
      const body = {
        date,
        items: [
          { startTime: '09:00', endTime: '10:00' },
          { startTime: '10:00', endTime: '11:00' },
          { startTime: '11:00', endTime: '12:00' },
        ],
        serviceIds: [service.id],
        dryRun: false,
      }
      const responses = await Promise.all([batch(body), batch(body), batch(body)])
      for (const response of responses) expect(response.status).toBe(200)
      const okCounts = responses.map((response) => Number(readPath(response.body, 'data', 'okCount')))
      expect(okCounts.reduce((sum, count) => sum + count, 0)).toBe(3)
      for (const response of responses) {
        for (const status of pluck(response.body, 'status', 'items')) expect(['CREATED', 'CONFLICT']).toContain(status)
      }
      expect(await slotIdsOn(date)).toHaveLength(3)
    })
  })

  describe('登入與 CSRF', () => {
    it('新的時段端點：未登入 401；缺少／錯誤 CSRF token 或跨站 Origin 回 403，資料不變', async () => {
      const service = await createService(t.prisma)
      const date = futureDate(3)
      const slotId = await createSlot(t.prisma, { date, serviceIds: [service.id] })
      const writes: EndpointCall[] = [
        { method: 'delete', path: `${SLOTS_PATH}/${slotId}`, query: { expectedVersion: 1 } },
        { method: 'post', path: `${SLOTS_PATH}/bulk-delete`, body: { slotIds: [slotId] } },
        {
          method: 'post',
          path: `${SLOTS_PATH}/batch`,
          body: { date: futureDate(4), items: [{ startTime: '09:00', endTime: '10:00' }], serviceIds: [service.id], dryRun: false },
        },
      ]

      const anonymous = await anonymousAgent(t)
      for (const call of writes) {
        const response = await sendCall(anonymous, call)
        expect(response.status, `${call.method} ${call.path}`).toBe(401)
        expect(errorCode(response.body)).toBe('UNAUTHENTICATED')

        const withoutToken = await sendCall(admin, call, { unset: CSRF_HEADER })
        expect(withoutToken.status, `${call.method} ${call.path}（無 token）`).toBe(403)
        expect(errorCode(withoutToken.body)).toBe('CSRF_INVALID')
        const wrongToken = await sendCall(admin, call, { headers: { [CSRF_HEADER]: 'wrong-token' } })
        expect(wrongToken.status, `${call.method} ${call.path}（錯誤 token）`).toBe(403)
        expect(errorCode(wrongToken.body)).toBe('CSRF_INVALID')
        const crossSite = await sendCall(admin, call, { headers: { Origin: 'http://evil.example' } })
        expect(crossSite.status, `${call.method} ${call.path}（跨站 Origin）`).toBe(403)
        expect(errorCode(crossSite.body)).toBe('CSRF_INVALID')
      }
      expect((await t.prisma.appointmentSlot.findMany({ select: { id: true } })).map((slot) => slot.id)).toEqual([slotId])
      expect(await t.prisma.auditLog.count({ where: { resourceType: 'appointment_slot' } })).toBe(0)
    })
  })
})
