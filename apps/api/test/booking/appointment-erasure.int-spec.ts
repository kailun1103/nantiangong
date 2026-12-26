import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppointmentRetentionService } from '../../src/modules/appointments/appointment-retention.service'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'
import { createService, createSlot, insertAppointment } from './fixtures'

describe('預約個資刪除', () => {
  let t: TestApp
  let admin: TestAgent
  let supervisor: TestAgent
  let serviceId: string
  let slotId: string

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
    serviceId = (await createService(t.prisma)).id
    slotId = await createSlot(t.prisma, { serviceIds: [serviceId], capacity: 5 })
  })

  const PRIVATE = { participantName: '陳私密', phone: '0987654321' }
  async function insert(status: 'PENDING' | 'CANCELLED'): Promise<string> {
    const id = await insertAppointment(t.prisma, { serviceId, slotId, status, ...PRIVATE })
    await t.prisma.appointment.update({
      where: { id },
      data: { lineId: 'secret-line', note: '私密備註', internalNote: '私密內部備註', requestHash: 'original-hash' },
    })
    await t.prisma.appointmentLog.create({ data: { appointmentId: id, action: 'STATUS_CHANGED', reason: '私密原因' } })
    return id
  }
  const erase = (agent: TestAgent, id: string, expectedVersion = 1) =>
    agent.patch(`/api/v1/admin/appointments/${id}/erase`).send({ expectedVersion })

  async function expectNoPersonalData(id: string): Promise<void> {
    const row = await t.prisma.appointment.findUniqueOrThrow({ where: { id }, include: { logs: true } })
    expect(JSON.stringify(row)).not.toMatch(/私密|0987654321|secret-line|original-hash/)
    expect(row.personalDataErasedAt).not.toBeNull()
    expect(row).toMatchObject({ serviceId, slotId, phoneNormalized: '' })
  }

  it('管理員刪除後不留個資，保留服務與時間；不能再變更或重複刪除', async () => {
    const id = await insert('CANCELLED')
    const response = await erase(supervisor, id).expect(200)
    expect(readPath(response.body, 'data', 'erasedAt')).toEqual(expect.any(String))
    expect(readPath(response.body, 'data', 'allowedStatuses')).toEqual([])
    await expectNoPersonalData(id)

    expect(errorCode((await erase(supervisor, id, 2)).body)).toBe('INVALID_TRANSITION')
    const note = await admin.patch(`/api/v1/admin/appointments/${id}/notes`).send({ expectedVersion: 2, internalNote: '再加註' })
    expect(errorCode(note.body)).toBe('INVALID_TRANSITION')
    const logs = await admin.get(`/api/v1/admin/appointments/${id}/logs`).expect(200)
    expect(JSON.stringify(logs.body)).toContain('DATA_ERASED')
    const audit = await supervisor.get('/api/v1/admin/audit-logs?category=appointment').expect(200)
    expect(JSON.stringify(audit.body)).toContain('appointment.data_erased')
    expect(JSON.stringify(audit.body)).not.toContain('私密')
  })

  it('進行中、版本不符或權限不足時不刪除', async () => {
    const pending = await insert('PENDING')
    expect(errorCode((await erase(supervisor, pending)).body)).toBe('INVALID_TRANSITION')
    const cancelled = await insert('CANCELLED')
    expect(errorCode((await erase(supervisor, cancelled, 9)).body)).toBe('EDIT_CONFLICT')
    await erase(admin, cancelled).expect(403)
    expect(await t.prisma.appointment.count({ where: { participantName: PRIVATE.participantName } })).toBe(2)
  })

  it('滿三年自動清除，不論狀態；未滿三年不動', async () => {
    const id = await insert('PENDING')
    const { endsAt } = await t.prisma.appointmentSlot.findUniqueOrThrow({ where: { id: slotId } })
    const retention = t.app.get(AppointmentRetentionService)
    const years = (count: number, extraDays: number) => {
      const date = new Date(endsAt)
      date.setUTCFullYear(date.getUTCFullYear() + count)
      return new Date(date.getTime() + extraDays * 24 * 60 * 60 * 1000)
    }
    expect(await retention.eraseExpired(years(3, -1))).toBe(0)
    const later = years(3, 2)
    expect(await retention.eraseExpired(later)).toBe(1)
    await expectNoPersonalData(id)
    expect(await retention.eraseExpired(later)).toBe(0)
    const overdue = await admin.get('/api/v1/admin/appointments?overdue=true').expect(200)
    expect(readPath(overdue.body, 'meta', 'total')).toBe(0)
  })
})
