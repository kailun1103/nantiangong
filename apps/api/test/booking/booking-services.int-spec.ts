import type TestAgent from 'supertest/lib/agent'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'
import { apply, createService, createSlot, futureDate, insertAppointment, publishEntry } from './fixtures'

describe('預約服務設定與總覽', () => {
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

  it('列表含未發布、停用、封存服務，並顯示公開狀態與未來時段／有效預約數', async () => {
    const published = await createService(t.prisma, { code: 'a-published', name: '補運祭改' })
    await createService(t.prisma, { code: 'b-draft', name: '草稿服務', published: false, bookingEnabled: false })
    await createService(t.prisma, { code: 'c-archived', archived: true })
    const slotId = await createSlot(t.prisma, { serviceIds: [published.id], capacity: 2 })
    await createSlot(t.prisma, { serviceIds: [published.id], startTime: '11:00', endTime: '12:00', isOpen: false })
    await insertAppointment(t.prisma, { serviceId: published.id, slotId })

    const response = await admin.get('/api/v1/admin/booking-services').expect(200)
    expect(readPath(response.body, 'data')).toEqual([
      expect.objectContaining({
        code: 'a-published',
        name: '補運祭改',
        publicStatus: 'PUBLISHED',
        bookingEnabled: true,
        bookable: true,
        futureSlotCount: 2,
        futureOpenSlotCount: 1,
        futureActiveAppointmentCount: 1,
        version: 1,
      }),
      expect.objectContaining({ code: 'b-draft', name: '草稿服務', publicStatus: 'UNPUBLISHED', bookable: false }),
      expect.objectContaining({ code: 'c-archived', publicStatus: 'ARCHIVED', bookable: false }),
    ])
  })

  it('名稱以已發布版本為準，草稿修改不影響', async () => {
    const service = await createService(t.prisma, { name: '舊名稱' })
    await t.prisma.contentEntry.update({ where: { id: service.contentEntryId }, data: { draftPayload: { name: '草稿新名稱' } } })
    const before = await admin.get(`/api/v1/admin/booking-services/${service.id}`).expect(200)
    expect(readPath(before.body, 'data', 'name')).toBe('舊名稱')
    await publishEntry(t.prisma, service.contentEntryId, { name: '新名稱' })
    const after = await admin.get(`/api/v1/admin/booking-services/${service.id}`).expect(200)
    expect(readPath(after.body, 'data', 'name')).toBe('新名稱')
  })

  it('最後更新者：未修改過為 null；PATCH 後列表、詳細、PATCH 回應都帶操作者', async () => {
    const service = await createService(t.prisma)
    const before = await admin.get(`/api/v1/admin/booking-services/${service.id}`).expect(200)
    expect(readPath(before.body, 'data', 'updatedBy')).toBeNull()

    const editor = await createAdminUser(t.prisma, { displayName: '王管理' })
    const editorAgent = (await loginAs(t, editor)).agent
    const editorRef = { id: editor.id, displayName: '王管理' }
    const patched = await editorAgent
      .patch(`/api/v1/admin/booking-services/${service.id}`)
      .send({ expectedVersion: 1, bookingEnabled: false })
      .expect(200)
    expect(readPath(patched.body, 'data', 'updatedBy')).toEqual(editorRef)
    const detail = await admin.get(`/api/v1/admin/booking-services/${service.id}`).expect(200)
    expect(readPath(detail.body, 'data', 'updatedBy')).toEqual(editorRef)
    const list = await admin.get('/api/v1/admin/booking-services').expect(200)
    expect(readPath(list.body, 'data', '0', 'updatedBy')).toEqual(editorRef)
  })

  it('PATCH：版本檢查、audit、關閉預約只停止新申請', async () => {
    const service = await createService(t.prisma)
    const slotId = await createSlot(t.prisma, { serviceIds: [service.id], capacity: 2 })
    await apply(t, { serviceId: service.id, slotId })

    const updated = await admin
      .patch(`/api/v1/admin/booking-services/${service.id}`)
      .send({ expectedVersion: 1, bookingEnabled: false, specialDateOnly: true })
      .expect(200)
    expect(readPath(updated.body, 'data')).toMatchObject({ bookingEnabled: false, specialDateOnly: true, bookable: false, version: 2 })

    const stale = await admin.patch(`/api/v1/admin/booking-services/${service.id}`).send({ expectedVersion: 1, bookingEnabled: true })
    expect(errorCode(stale.body)).toBe('EDIT_CONFLICT')
    const empty = await admin.patch(`/api/v1/admin/booking-services/${service.id}`).send({ expectedVersion: 2 })
    expect(errorCode(empty.body)).toBe('VALIDATION_ERROR')
    const missing = await admin.patch('/api/v1/admin/booking-services/00000000-0000-4000-8000-000000000000').send({ expectedVersion: 1, bookingEnabled: true })
    expect(missing.status).toBe(404)

    const audit = await t.prisma.auditLog.findFirstOrThrow({ where: { action: 'booking_service.updated' } })
    expect(audit).toMatchObject({ resourceType: 'booking_service', resourceId: service.id })
    expect(audit.changes).toEqual({ bookingEnabled: { from: true, to: false }, specialDateOnly: { from: false, to: true } })

    const rejected = await apply(t, { serviceId: service.id, slotId, participantName: '關閉後' })
    expect(errorCode(rejected.body)).toBe('SERVICE_UNAVAILABLE')
    expect(await t.prisma.appointment.count({ where: { slotId } })).toBe(1)

    // 內容草稿不受影響
    const entry = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: service.contentEntryId } })
    expect(entry.draftVersion).toBe(1)
  })

  it('總覽：今日預約、近期已確認與內容摘要（待審、近期發布）', async () => {
    const service = await createService(t.prisma, { name: '命盤論事' })
    const todaySlot = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(0), startTime: '23:58', endTime: '23:59' })
    const upcoming = await createSlot(t.prisma, { serviceIds: [service.id], date: futureDate(2) })
    await insertAppointment(t.prisma, { serviceId: service.id, slotId: todaySlot })
    await insertAppointment(t.prisma, { serviceId: service.id, slotId: upcoming, status: 'CONFIRMED' })

    const user = await t.prisma.adminUser.findFirstOrThrow()
    const event = await t.prisma.contentEntry.create({
      data: {
        kind: 'EVENT',
        slug: 'winter',
        draftPayload: { title: '冬季法會' },
        draftVersion: 2,
        reviewRequestedVersion: 2,
        reviewRequestedById: user.id,
        reviewRequestedAt: new Date(),
      },
    })

    const response = await admin.get('/api/v1/admin/dashboard').expect(200)
    const appointments = readPath(response.body, 'data', 'appointments', 'data')
    expect(appointments).toMatchObject({ today: futureDate(0), todayCount: 1, pendingCount: 1, overdueCount: 0 })
    expect(readPath(appointments, 'upcomingConfirmed')).toEqual([expect.objectContaining({ status: 'CONFIRMED' })])

    const content = readPath(response.body, 'data', 'content')
    expect(readPath(content, 'error')).toBeNull()
    expect(readPath(content, 'data', 'pendingReviewCount')).toBe(1)
    expect(readPath(content, 'data', 'pendingReview')).toEqual([expect.objectContaining({ entryId: event.id, kind: 'EVENT', title: '冬季法會' })])
    expect(readPath(content, 'data', 'recentPublished')).toEqual([
      expect.objectContaining({ entryId: service.contentEntryId, kind: 'SERVICE', title: '命盤論事' }),
    ])

    const unauthenticated = await t.http().get('/api/v1/admin/dashboard')
    expect(unauthenticated.status).toBe(401)
  })

  it('總覽：單筆內容（首頁、宮廟資料、網站資訊）標題顯示種類名稱，不顯示內部 key；無標題的多筆內容退回 slug', async () => {
    const user = await t.prisma.adminUser.findFirstOrThrow()
    const home = await t.prisma.contentEntry.create({
      data: {
        kind: 'HOME',
        key: 'home',
        draftPayload: { kind: 'HOME' },
        draftVersion: 2,
        reviewRequestedVersion: 2,
        reviewRequestedById: user.id,
        reviewRequestedAt: new Date(),
      },
    })
    const settings = await t.prisma.contentEntry.create({ data: { kind: 'SITE_SETTINGS', key: 'site-settings', draftPayload: {} } })
    await publishEntry(t.prisma, settings.id, { kind: 'SITE_SETTINGS' })
    // 宮廟資料的 payload 有 name（宮名），總覽仍顯示種類名稱
    const temple = await t.prisma.contentEntry.create({ data: { kind: 'TEMPLE', key: 'temple', draftPayload: {} } })
    await publishEntry(t.prisma, temple.id, { kind: 'TEMPLE', name: '南天宮道士壇・禾光道室' })
    const untitled = await t.prisma.contentEntry.create({ data: { kind: 'EVENT', slug: 'untitled-event', draftPayload: {} } })
    await publishEntry(t.prisma, untitled.id, { kind: 'EVENT', title: '' })

    const response = await admin.get('/api/v1/admin/dashboard').expect(200)
    const content = readPath(response.body, 'data', 'content', 'data')
    expect(readPath(content, 'pendingReview')).toEqual([expect.objectContaining({ entryId: home.id, kind: 'HOME', title: '首頁' })])
    const published = readPath(content, 'recentPublished')
    expect(published).toHaveLength(3)
    expect(published).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entryId: settings.id, kind: 'SITE_SETTINGS', title: '網站資訊' }),
        expect.objectContaining({ entryId: temple.id, kind: 'TEMPLE', title: '宮廟資料' }),
        expect.objectContaining({ entryId: untitled.id, kind: 'EVENT', title: 'untitled-event' }),
      ]),
    )
    const titles = JSON.stringify(content)
    expect(titles).not.toContain('"title":"home"')
    expect(titles).not.toContain('"title":"site-settings"')
  })
})
