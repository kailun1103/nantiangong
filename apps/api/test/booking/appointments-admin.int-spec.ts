import { randomUUID } from 'node:crypto'
import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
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
import { activeCount, apply, createService, createSlot, futureDate, insertAppointment, unpublishEntry } from './fixtures'

const HOUR_MS = 60 * 60 * 1000

describe('後台預約處理', () => {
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

  async function applyOk(serviceId: string, slotId: string, participantName = '王小明'): Promise<string> {
    const response = await apply(t, { serviceId, slotId, participantName })
    expect(response.status).toBe(201)
    const reference = readString(response.body, 'data', 'reference')
    const row = await t.prisma.appointment.findUniqueOrThrow({ where: { reference } })
    return row.id
  }

  function setStatus(agent: TestAgent, id: string, body: Record<string, unknown>) {
    return agent.patch(`/api/v1/admin/appointments/${id}/status`).send(body)
  }

  it('B03：待確認先占名額；確認不增加占用；取消只釋放一次；終態不能再轉換', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 1 })
    const id = await applyOk(service.id, slotId)

    const full = await apply(t, { serviceId: service.id, slotId, participantName: '第二位' })
    expect(errorCode(full.body)).toBe('SLOT_FULL')

    const confirmed = await setStatus(admin, id, { expectedVersion: 1, status: 'CONFIRMED' }).expect(200)
    expect(readPath(confirmed.body, 'data', 'status')).toBe('CONFIRMED')
    expect(readPath(confirmed.body, 'data', 'version')).toBe(2)
    expect(readPath(confirmed.body, 'data', 'allowedStatuses')).toEqual(['CANCELLED'])
    expect(await activeCount(t.prisma, slotId)).toBe(1)

    const noReason = await setStatus(admin, id, { expectedVersion: 2, status: 'CANCELLED' })
    expect(errorCode(noReason.body)).toBe('VALIDATION_ERROR')
    expect(readPath(noReason.body, 'error', 'fieldErrors', 'reason')).toBeDefined()

    await setStatus(admin, id, { expectedVersion: 2, status: 'CANCELLED', reason: '民眾來電取消' }).expect(200)
    expect(await activeCount(t.prisma, slotId)).toBe(0)

    const again = await setStatus(admin, id, { expectedVersion: 3, status: 'CANCELLED', reason: '重複' })
    expect(errorCode(again.body)).toBe('INVALID_TRANSITION')
    const revive = await setStatus(admin, id, { expectedVersion: 3, status: 'CONFIRMED' })
    expect(errorCode(revive.body)).toBe('INVALID_TRANSITION')

    // 釋放後只能再成立一筆
    await applyOk(service.id, slotId, '第三位')
    const stillFull = await apply(t, { serviceId: service.id, slotId, participantName: '第四位' })
    expect(errorCode(stillFull.body)).toBe('SLOT_FULL')

    const logs = await admin.get(`/api/v1/admin/appointments/${id}/logs`).expect(200)
    expect(readPath(logs.body, 'data')).toEqual([
      expect.objectContaining({ action: 'CREATED', toStatus: 'PENDING', actor: null }),
      expect.objectContaining({ action: 'STATUS_CHANGED', fromStatus: 'PENDING', toStatus: 'CONFIRMED' }),
      expect.objectContaining({ action: 'STATUS_CHANGED', fromStatus: 'CONFIRMED', toStatus: 'CANCELLED', reason: '民眾來電取消' }),
    ])
  })

  it('B03：不受理需原因並釋放名額；完成只限已開始的已確認預約', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 1 })
    const id = await applyOk(service.id, slotId)
    await setStatus(admin, id, { expectedVersion: 1, status: 'REJECTED', reason: '日期不適合' }).expect(200)
    expect(await activeCount(t.prisma, slotId)).toBe(0)

    const futureId = await applyOk(service.id, slotId, '第二位')
    await setStatus(admin, futureId, { expectedVersion: 1, status: 'CONFIRMED' }).expect(200)
    const tooEarly = await setStatus(admin, futureId, { expectedVersion: 2, status: 'COMPLETED' })
    expect(errorCode(tooEarly.body)).toBe('INVALID_TRANSITION')

    const pastSlot = await createSlot(t.prisma, {
      serviceIds: [service.id],
      startsAt: new Date(Date.now() - 2 * HOUR_MS),
      endsAt: new Date(Date.now() - HOUR_MS),
    })
    const pastId = await insertAppointment(t.prisma, { serviceId: service.id, slotId: pastSlot, status: 'CONFIRMED' })
    const detail = await admin.get(`/api/v1/admin/appointments/${pastId}`).expect(200)
    expect(readPath(detail.body, 'data', 'allowedStatuses')).toEqual(['COMPLETED', 'CANCELLED'])
    const completed = await setStatus(admin, pastId, { expectedVersion: 1, status: 'COMPLETED' }).expect(200)
    expect(readPath(completed.body, 'data', 'status')).toBe('COMPLETED')
    expect(readPath(completed.body, 'data', 'canReschedule')).toBe(false)
  })

  it('B03／D01：超過 24 小時的待確認不自動失效，總覽與列表筆數一致且仍占名額', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 1 })
    const otherSlot = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '11:00', endTime: '12:00', capacity: 2 })
    const oldId = await insertAppointment(t.prisma, {
      serviceId: service.id,
      slotId,
      createdAt: new Date(Date.now() - 25 * HOUR_MS),
    })
    await applyOk(service.id, otherSlot, '新申請')

    const dashboard = await admin.get('/api/v1/admin/dashboard').expect(200)
    expect(readPath(dashboard.body, 'data', 'appointments', 'error')).toBeNull()
    expect(readPath(dashboard.body, 'data', 'appointments', 'data', 'overdueCount')).toBe(1)
    expect(readPath(dashboard.body, 'data', 'appointments', 'data', 'pendingCount')).toBe(2)

    const overdue = await admin.get('/api/v1/admin/appointments').query({ overdue: 'true' }).expect(200)
    expect(readPath(overdue.body, 'meta', 'total')).toBe(1)
    expect(readPath(overdue.body, 'data', '0')).toMatchObject({ id: oldId, status: 'PENDING', waitingOverdue: true })

    const pending = await admin.get('/api/v1/admin/appointments').query({ status: 'PENDING' }).expect(200)
    expect(readPath(pending.body, 'meta', 'total')).toBe(2)

    const full = await apply(t, { serviceId: service.id, slotId })
    expect(errorCode(full.body)).toBe('SLOT_FULL')
    const detail = await admin.get(`/api/v1/admin/appointments/${oldId}`).expect(200)
    expect(readPath(detail.body, 'data', 'status')).toBe('PENDING')
  })

  it('B04：兩位管理員同時確認／取消同一預約，只有一個成立，時間軸正確', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 1 })
    const id = await applyOk(service.id, slotId)

    const [confirm, cancel] = await Promise.all([
      setStatus(admin, id, { expectedVersion: 1, status: 'CONFIRMED' }),
      setStatus(supervisor, id, { expectedVersion: 1, status: 'CANCELLED', reason: '民眾取消' }),
    ])
    const results = [confirm, cancel].map((response) => (response.status === 200 ? 'OK' : errorCode(response.body)))
    expect(results.sort()).toEqual(['EDIT_CONFLICT', 'OK'])

    const logs = await t.prisma.appointmentLog.findMany({ where: { appointmentId: id }, orderBy: { createdAt: 'asc' } })
    expect(logs.map((log) => log.action)).toEqual(['CREATED', 'STATUS_CHANGED'])
    const row = await t.prisma.appointment.findUniqueOrThrow({ where: { id } })
    expect(row.version).toBe(2)
    expect(logs[1]?.toStatus).toBe(row.status)
  })

  it('B05：改期到最後名額與另一筆申請競爭不超收；失敗時原時段與狀態不變', async () => {
    const service = await createService(t.prisma)
    const source = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '09:00', endTime: '10:00', capacity: 1 })
    const target = await createSlot(t.prisma, { serviceIds: [service.id], startTime: '10:00', endTime: '11:00', capacity: 1 })

    for (let round = 0; round < 5; round += 1) {
      await t.prisma.appointmentLog.deleteMany()
      await t.prisma.appointment.deleteMany()
      const id = await applyOk(service.id, source)
      await setStatus(admin, id, { expectedVersion: 1, status: 'CONFIRMED' }).expect(200)

      const [moved, applied] = await Promise.all([
        admin
          .patch(`/api/v1/admin/appointments/${id}/reschedule`)
          .send({ expectedVersion: 2, serviceId: service.id, slotId: target, reason: '民眾改時間' }),
        apply(t, { serviceId: service.id, slotId: target, participantName: `競爭者${round}` }),
      ])
      const outcomes = [moved, applied].map((response) => (response.status < 300 ? 'OK' : errorCode(response.body)))
      expect(outcomes.filter((outcome) => outcome === 'OK')).toHaveLength(1)
      expect(outcomes.filter((outcome) => outcome === 'SLOT_FULL')).toHaveLength(1)
      expect(await activeCount(t.prisma, target)).toBe(1)

      const row = await t.prisma.appointment.findUniqueOrThrow({ where: { id } })
      if (moved.status === 200) {
        expect(row).toMatchObject({ slotId: target, status: 'PENDING', version: 3 })
        expect(await activeCount(t.prisma, source)).toBe(0)
      } else {
        expect(row).toMatchObject({ slotId: source, status: 'CONFIRMED', version: 2 })
        expect(await t.prisma.appointmentLog.count({ where: { appointmentId: id, action: 'RESCHEDULED' } })).toBe(0)
      }
    }
  })

  it('改期：同時段換服務扣除自己的占用；服務不符、關閉、換成未開放的服務都保留原預約', async () => {
    const a = await createService(t.prisma)
    const b = await createService(t.prisma)
    const c = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [a.id, b.id, c.id], capacity: 1 })
    const closed = await createSlot(t.prisma, { serviceIds: [a.id], startTime: '13:00', endTime: '14:00', isOpen: false })
    const onlyA = await createSlot(t.prisma, { serviceIds: [a.id], startTime: '15:00', endTime: '16:00' })
    const id = await applyOk(a.id, slotId)

    const swap = await admin
      .patch(`/api/v1/admin/appointments/${id}/reschedule`)
      .send({ expectedVersion: 1, serviceId: b.id, slotId, reason: '改辦其他服務' })
      .expect(200)
    expect(readPath(swap.body, 'data', 'service', 'id')).toBe(b.id)
    expect(readPath(swap.body, 'data', 'snapshot', 'serviceCode')).toBe(a.code)
    expect(await activeCount(t.prisma, slotId)).toBe(1)

    const mismatch = await admin
      .patch(`/api/v1/admin/appointments/${id}/reschedule`)
      .send({ expectedVersion: 2, serviceId: b.id, slotId: onlyA, reason: '改時間' })
    expect(errorCode(mismatch.body)).toBe('SLOT_CLOSED')
    const closedResult = await admin
      .patch(`/api/v1/admin/appointments/${id}/reschedule`)
      .send({ expectedVersion: 2, serviceId: a.id, slotId: closed, reason: '改時間' })
    expect(errorCode(closedResult.body)).toBe('SLOT_CLOSED')
    await unpublishEntry(t.prisma, c.contentEntryId)
    const unavailable = await admin
      .patch(`/api/v1/admin/appointments/${id}/reschedule`)
      .send({ expectedVersion: 2, serviceId: c.id, slotId, reason: '改服務' })
    expect(errorCode(unavailable.body)).toBe('SERVICE_UNAVAILABLE')
    const noReason = await admin
      .patch(`/api/v1/admin/appointments/${id}/reschedule`)
      .send({ expectedVersion: 2, serviceId: a.id, slotId: onlyA })
    expect(errorCode(noReason.body)).toBe('VALIDATION_ERROR')

    const row = await t.prisma.appointment.findUniqueOrThrow({ where: { id } })
    expect(row).toMatchObject({ slotId, serviceId: b.id, version: 2 })

    const moved = await admin
      .patch(`/api/v1/admin/appointments/${id}/reschedule`)
      .send({ expectedVersion: 2, serviceId: a.id, slotId: onlyA, reason: '改時間' })
      .expect(200)
    expect(readPath(moved.body, 'data', 'slot', 'id')).toBe(onlyA)
    const logs = await admin.get(`/api/v1/admin/appointments/${id}/logs`).expect(200)
    expect(readPath(logs.body, 'data', '2')).toMatchObject({
      action: 'RESCHEDULED',
      fromSlot: expect.objectContaining({ id: slotId }),
      toSlot: expect.objectContaining({ id: onlyA }),
      fromService: expect.objectContaining({ id: b.id }),
      toService: expect.objectContaining({ id: a.id }),
      reason: '改時間',
    })
  })

  it('內部備註：版本檢查、寫紀錄但不保存內容', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id] })
    const id = await applyOk(service.id, slotId)

    const saved = await admin
      .patch(`/api/v1/admin/appointments/${id}/notes`)
      .send({ expectedVersion: 1, internalNote: '  已電話聯繫  ' })
      .expect(200)
    expect(readPath(saved.body, 'data', 'internalNote')).toBe('已電話聯繫')
    expect(readPath(saved.body, 'data', 'version')).toBe(2)

    const stale = await admin.patch(`/api/v1/admin/appointments/${id}/notes`).send({ expectedVersion: 1, internalNote: '覆寫' })
    expect(errorCode(stale.body)).toBe('EDIT_CONFLICT')

    const cleared = await admin.patch(`/api/v1/admin/appointments/${id}/notes`).send({ expectedVersion: 2, internalNote: '' }).expect(200)
    expect(readPath(cleared.body, 'data', 'internalNote')).toBeNull()

    const logs = await t.prisma.appointmentLog.findMany({ where: { appointmentId: id, action: 'NOTE_UPDATED' } })
    expect(logs).toHaveLength(2)
    expect(JSON.stringify(logs)).not.toContain('已電話聯繫')

    const missing = await admin.get(`/api/v1/admin/appointments/${randomUUID()}`)
    expect(missing.status).toBe(404)
    const invalid = await admin.get('/api/v1/admin/appointments/not-a-uuid')
    expect(invalid.status).toBe(404)
  })

  it('列表：日期區間（台北）、服務、關鍵字（姓名／電話／編號）、排序與分頁', async () => {
    const a = await createService(t.prisma)
    const b = await createService(t.prisma)
    const day1 = await createSlot(t.prisma, { serviceIds: [a.id, b.id], date: futureDate(2), capacity: 5 })
    const day2 = await createSlot(t.prisma, { serviceIds: [a.id, b.id], date: futureDate(4), capacity: 5 })
    const first = await apply(t, { serviceId: a.id, slotId: day2, participantName: '陳大文', phone: '02-2345-6789' })
    await apply(t, { serviceId: b.id, slotId: day1, participantName: '林小美', phone: '0987-654-321' })
    await apply(t, { serviceId: a.id, slotId: day1, participantName: '張三', phone: '0911-111-111' })
    const reference = readString(first.body, 'data', 'reference')

    const byDate = await admin.get('/api/v1/admin/appointments').query({ from: futureDate(4), to: futureDate(4) }).expect(200)
    expect(readPath(byDate.body, 'meta', 'total')).toBe(1)

    const byService = await admin.get('/api/v1/admin/appointments').query({ serviceId: b.id }).expect(200)
    expect(readPath(byService.body, 'data', '0', 'participantName')).toBe('林小美')

    for (const q of ['陳大', '2345-6789', reference.toLowerCase()]) {
      const found = await admin.get('/api/v1/admin/appointments').query({ q }).expect(200)
      expect(readPath(found.body, 'meta', 'total')).toBe(1)
      expect(readPath(found.body, 'data', '0', 'reference')).toBe(reference)
    }

    const sorted = await admin.get('/api/v1/admin/appointments').query({ sort: 'startsAt', order: 'desc', pageSize: '2' }).expect(200)
    expect(readPath(sorted.body, 'meta')).toEqual({ page: 1, pageSize: 2, total: 3 })
    expect(readPath(sorted.body, 'data', '0', 'participantName')).toBe('陳大文')

    const byCreated = await admin.get('/api/v1/admin/appointments').query({ sort: 'createdAt', order: 'asc' }).expect(200)
    expect(readPath(byCreated.body, 'data', '0', 'participantName')).toBe('陳大文')

    const badRange = await admin.get('/api/v1/admin/appointments').query({ from: futureDate(4), to: futureDate(1) })
    expect(errorCode(badRange.body)).toBe('VALIDATION_ERROR')
    const badSort = await admin.get('/api/v1/admin/appointments').query({ sort: 'phone' })
    expect(errorCode(badSort.body)).toBe('VALIDATION_ERROR')
  })

  it('CSV 匯出：限主管、處理逗號／引號／換行／公式前綴、audit 只記範圍與筆數', async () => {
    const service = await createService(t.prisma, { name: '補運,祭改' })
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 5 })
    await apply(t, { serviceId: service.id, slotId, participantName: '=HYPERLINK("x")', note: '第一行\n第二行' })

    const forbidden = await admin.get('/api/v1/admin/appointments/export.csv')
    expect(forbidden.status).toBe(403)

    const response = await supervisor.get('/api/v1/admin/appointments/export.csv').query({ q: 'HYPERLINK' }).buffer(true)
    expect(response.status).toBe(200)
    expect(response.headers['content-type']).toContain('text/csv')
    expect(response.headers['content-disposition']).toMatch(/attachment; filename="appointments-\d{8}\.csv"/)
    const text = response.text
    expect(text.startsWith('﻿預約編號,狀態,服務')).toBe(true)
    expect(text).toContain('"\'=HYPERLINK(""x"")"')
    expect(text).toContain('"補運,祭改"')
    expect(text).toContain('"第一行\n第二行"')
    expect(text).toContain('0912345678')
    expect(text.split('\r\n')).toHaveLength(3)

    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'appointment.exported' } })
    expect(audit.resourceType).toBe('appointment')
    const changes = JSON.stringify(audit.changes)
    expect(changes).toContain('"count":1')
    expect(changes).toContain('"hasKeyword":true')
    expect(changes).not.toContain('HYPERLINK')
    expect(changes).not.toContain('0912345678')
  })
})
