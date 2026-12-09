import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AuditService } from '../../src/modules/audit/audit.service'
import {
  createAdminUser,
  createTestApp,
  type CreatedAdminUser,
  errorCode,
  loginAs,
  readPath,
  resetDatabase,
  type TestApp,
} from '../helpers'
import { clearMediaRoot, createMediaFixture, createOpsFixture } from './fixtures'

function rows(body: unknown): Array<Record<string, unknown>> {
  const data = readPath(body, 'data')
  if (!Array.isArray(data)) throw new Error(`預期 data 為陣列：${JSON.stringify(body)}`)
  return data.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
}

// 操作紀錄查詢：權限範圍、篩選（類型、對象、操作者、台北日期）、分頁、預約時間軸整合、敏感資料
describe('GET /admin/audit-logs', () => {
  let t: TestApp
  let supervisor: CreatedAdminUser
  let admin: CreatedAdminUser

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    await clearMediaRoot(t.config.storage.mediaRoot)
    supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR', displayName: '林主管' })
    admin = await createAdminUser(t.prisma, { role: 'ADMIN', displayName: '陳管理員' })
  })

  async function seedLogs(): Promise<void> {
    const at = (iso: string) => new Date(iso)
    await t.prisma.auditLog.createMany({
      data: [
        // 台北 2026-12-08 23:59:59（UTC 15:59:59）
        { actorId: admin.id, resourceType: 'content_entry', resourceId: 'c-1', action: 'content.draft_saved', createdAt: at('2026-12-08T15:59:59Z') },
        // 台北 2026-12-09 00:00
        { actorId: supervisor.id, resourceType: 'content_entry', resourceId: 'c-1', action: 'content.published', createdAt: at('2026-12-08T16:00:00Z'), changes: { status: { from: 'DRAFT', to: 'PUBLISHED' } } },
        { actorId: supervisor.id, resourceType: 'admin_user', resourceId: admin.id, action: 'admin_user.disabled', createdAt: at('2026-12-09T01:00:00Z'), changes: { status: { from: 'ACTIVE', to: 'DISABLED' } } },
        { actorId: supervisor.id, resourceType: 'admin_user', resourceId: supervisor.id, action: 'auth.login', createdAt: at('2026-12-09T02:00:00Z') },
        { actorId: null, resourceType: 'maintenance_run', resourceId: 'r-1', action: 'maintenance.backup_succeeded', createdAt: at('2026-12-09T03:00:00Z') },
        { actorId: admin.id, resourceType: 'media_asset', resourceId: 'm-1', action: 'media.updated', createdAt: at('2026-12-09T04:00:00Z') },
        { actorId: admin.id, resourceType: 'appointment_slot', resourceId: 's-1', action: 'slot.created', createdAt: at('2026-12-09T05:00:00Z') },
        { actorId: supervisor.id, resourceType: 'mystery', resourceId: 'x-1', action: 'mystery.done', createdAt: at('2026-12-09T06:00:00Z') },
        // 未經 AuditService 寫入、含敏感鍵的舊資料：讀出時仍要剔除
        {
          actorId: supervisor.id,
          resourceType: 'admin_user',
          resourceId: admin.id,
          action: 'admin_user.password_reset',
          createdAt: at('2026-12-09T07:00:00Z'),
          changes: { password: 'secret', passwordHash: '$argon2id$x', resetToken: 'reset-token-value-xyz', cookie: 'ntg.sid=cookie-value-xyz', note: '已重設' },
        },
      ],
    })
  }

  it('未登入回 401', async () => {
    await t.http().get('/api/v1/admin/audit-logs').expect(401)
    await t.http().get('/api/v1/admin/audit-logs/actors').expect(401)
  })

  it('一般管理員只看預約／時段／預約服務／內容／媒體；要求帳號、驗證、維護類回 403', async () => {
    await seedLogs()
    const { agent } = await loginAs(t, admin)
    const response = await agent.get('/api/v1/admin/audit-logs').query({ pageSize: 100 }).expect(200)
    const categories = new Set(rows(response.body).map((row) => row.category))
    expect([...categories].sort()).toEqual(['content', 'media', 'slot'])
    for (const category of ['account', 'auth', 'maintenance', 'other']) {
      const denied = await agent.get('/api/v1/admin/audit-logs').query({ category }).expect(403)
      expect(errorCode(denied.body)).toBe('FORBIDDEN')
    }
    // 依對象查帳號紀錄也看不到
    const byResource = await agent.get('/api/v1/admin/audit-logs').query({ resourceId: admin.id }).expect(200)
    expect(rows(byResource.body)).toEqual([])
    // 可篩選的操作者只來自可見紀錄
    const actors = await agent.get('/api/v1/admin/audit-logs/actors').expect(200)
    expect(rows(actors.body).map((row) => row.displayName).sort()).toEqual(['林主管', '陳管理員'].sort())
  })

  it('主管看全部（含帳號、驗證、維護與未分類），由新到舊並分頁', async () => {
    await seedLogs()
    const { agent } = await loginAs(t, supervisor)
    const all = await agent.get('/api/v1/admin/audit-logs').query({ pageSize: 100 }).expect(200)
    // 登入本身也會寫入 auth.login
    const actions = rows(all.body).map((row) => row.action)
    expect(actions).toEqual(expect.arrayContaining(['admin_user.disabled', 'auth.login', 'maintenance.backup_succeeded', 'mystery.done']))
    const byCategory = Object.fromEntries(rows(all.body).map((row) => [row.action, row.category]))
    expect(byCategory).toMatchObject({
      'admin_user.disabled': 'account',
      'auth.login': 'auth',
      'maintenance.backup_succeeded': 'maintenance',
      'mystery.done': 'other',
      'slot.created': 'slot',
    })

    const page1 = await agent.get('/api/v1/admin/audit-logs').query({ pageSize: 2, category: 'content' }).expect(200)
    expect(readPath(page1.body, 'meta')).toEqual({ page: 1, pageSize: 2, total: 2 })
    expect(rows(page1.body).map((row) => row.action)).toEqual(['content.published', 'content.draft_saved'])
    expect(rows(page1.body)[0]).toMatchObject({
      resourceType: 'content_entry',
      resourceId: 'c-1',
      actor: { id: supervisor.id, displayName: '林主管' },
      changes: { status: { from: 'DRAFT', to: 'PUBLISHED' } },
    })
    const page2 = await agent.get('/api/v1/admin/audit-logs').query({ pageSize: 1, page: 2, category: 'content' }).expect(200)
    expect(rows(page2.body).map((row) => row.action)).toEqual(['content.draft_saved'])
  })

  it('依台北日期、操作者、對象篩選', async () => {
    await seedLogs()
    const { agent } = await loginAs(t, supervisor)
    const onDay = await agent
      .get('/api/v1/admin/audit-logs')
      .query({ category: 'content', dateFrom: '2026-12-09', dateTo: '2026-12-09' })
      .expect(200)
    expect(rows(onDay.body).map((row) => row.action)).toEqual(['content.published'])
    const dayBefore = await agent
      .get('/api/v1/admin/audit-logs')
      .query({ category: 'content', dateTo: '2026-12-08' })
      .expect(200)
    expect(rows(dayBefore.body).map((row) => row.action)).toEqual(['content.draft_saved'])

    const byActor = await agent.get('/api/v1/admin/audit-logs').query({ actorId: admin.id, pageSize: 100 }).expect(200)
    expect(rows(byActor.body).map((row) => row.action).sort()).toEqual(['content.draft_saved', 'media.updated', 'slot.created'])
    const bySystem = await agent.get('/api/v1/admin/audit-logs').query({ actorId: 'system' }).expect(200)
    expect(rows(bySystem.body).map((row) => row.action)).toEqual(['maintenance.backup_succeeded'])
    expect(rows(bySystem.body)[0]?.actor).toBeNull()

    const byResource = await agent
      .get('/api/v1/admin/audit-logs')
      .query({ resourceType: 'admin_user', resourceId: admin.id })
      .expect(200)
    expect(rows(byResource.body).map((row) => row.action)).toEqual(['admin_user.password_reset', 'admin_user.disabled'])

    for (const query of [
      { dateFrom: '2026-02-30' },
      { dateFrom: '2026-12-10', dateTo: '2026-12-09' },
      { actorId: 'not-a-uuid' },
      { category: 'everything' },
      { path: '/etc/passwd' },
    ]) {
      const bad = await agent.get('/api/v1/admin/audit-logs').query(query).expect(400)
      expect(errorCode(bad.body)).toBe('VALIDATION_ERROR')
    }
  })

  it('紀錄不含密碼、Token、Cookie 等敏感鍵', async () => {
    await seedLogs()
    const { agent } = await loginAs(t, supervisor)
    const response = await agent.get('/api/v1/admin/audit-logs').query({ pageSize: 100 }).expect(200)
    const reset = rows(response.body).find((row) => row.action === 'admin_user.password_reset')
    expect(reset?.changes).toEqual({ note: '已重設' })
    const text = JSON.stringify(response.body)
    for (const secret of ['secret', '$argon2id', 'cookie-value-xyz', 'reset-token-value-xyz', admin.email]) {
      expect(text).not.toContain(secret)
    }
  })

  it('預約時間軸併入：只含狀態／時段／服務差異與原因，不含姓名電話；一般管理員可見', async () => {
    const fixture = await createOpsFixture(t.prisma, t.config.storage.mediaRoot, {
      supervisorId: supervisor.id,
      adminId: admin.id,
    })
    const newSlot = await t.prisma.appointmentSlot.create({
      data: { startsAt: new Date('2027-01-11T02:00:00Z'), endsAt: new Date('2027-01-11T03:00:00Z'), capacity: 2 },
    })
    await t.prisma.appointmentLog.create({
      data: {
        appointmentId: fixture.appointmentId,
        action: 'RESCHEDULED',
        actorId: admin.id,
        fromSlotId: fixture.slotId,
        toSlotId: newSlot.id,
        reason: '信眾來電改期',
        createdAt: new Date(Date.now() + 1000),
      },
    })
    const { agent } = await loginAs(t, admin)
    const response = await agent
      .get('/api/v1/admin/audit-logs')
      .query({ category: 'appointment', resourceId: fixture.appointmentId })
      .expect(200)
    const list = rows(response.body)
    expect(list.map((row) => row.action)).toEqual(['appointment.rescheduled', 'appointment.created'])
    expect(list[0]).toMatchObject({
      source: 'appointment_log',
      category: 'appointment',
      resourceType: 'appointment',
      actor: { id: admin.id, displayName: '陳管理員' },
      changes: { reason: '信眾來電改期' },
    })
    expect(readPath(list[0], 'changes', 'slot', 'from', 'startsAt')).toBeTypeOf('string')
    expect(readPath(list[0], 'changes', 'slot', 'to', 'startsAt')).toBeTypeOf('string')
    expect(list[1]).toMatchObject({ actor: null, changes: { status: { to: 'PENDING' } } })
    const text = JSON.stringify(response.body)
    expect(text).not.toContain('王小明')
    expect(text).not.toContain('0912345678')

    // 操作者篩選同時作用在預約時間軸
    const byActor = await agent.get('/api/v1/admin/audit-logs').query({ actorId: admin.id, category: 'appointment' }).expect(200)
    expect(rows(byActor.body).map((row) => row.action)).toEqual(['appointment.rescheduled'])
  })

  it('實際操作寫入的紀錄可查到正確 actor、時間與差異（登入、媒體回收）', async () => {
    const media = await createMediaFixture(t.prisma, t.config.storage.mediaRoot)
    const { agent } = await loginAs(t, supervisor)
    await agent.post(`/api/v1/admin/media/${media.id}/trash`).expect(200)

    const trashed = await agent.get('/api/v1/admin/audit-logs').query({ resourceId: media.id }).expect(200)
    const entry = rows(trashed.body).find((row) => row.action === 'media.trashed')
    expect(entry).toMatchObject({ category: 'media', actor: { id: supervisor.id, displayName: '林主管' } })
    expect(readPath(entry, 'changes', 'trashedAt', 'to')).toBeTypeOf('string')
    expect(Date.now() - new Date(String(entry?.createdAt)).getTime()).toBeLessThan(60_000)

    const logins = await agent.get('/api/v1/admin/audit-logs').query({ category: 'auth', actorId: supervisor.id }).expect(200)
    expect(rows(logins.body).map((row) => row.action)).toContain('auth.login')

    // AuditService.record 介面不變，寫入時已遮蔽敏感欄位
    await t.app.get(AuditService).record({
      actorId: supervisor.id,
      resourceType: 'content_entry',
      resourceId: 'c-9',
      action: 'content.updated',
      changes: { title: { from: 'a', to: 'b' }, sessionId: 'x' },
    })
    const content = await agent.get('/api/v1/admin/audit-logs').query({ resourceId: 'c-9' }).expect(200)
    expect(rows(content.body)[0]?.changes).toEqual({ title: { from: 'a', to: 'b' } })
  })
})
