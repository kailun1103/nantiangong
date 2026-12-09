import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AccountService } from '../../src/modules/auth/account.service'
import { extractToken, guestAgent as accountGuest, NEW_PASSWORD, uniqueEmail, waitForMail } from '../accounts/support'
import {
  API,
  type Actor,
  createMedia,
  createPublished,
  createSlot,
  enableBooking,
  loginActor,
  servicePayload,
  trashMedia,
  uniqueSlug,
} from '../content/support'
import { createAdminUser, createTestApp, DEFAULT_TEST_PASSWORD, loginAs, readPath, readString, resetDatabase, type TestApp } from '../helpers'

// O01（整合）：以真實 API 操作「發布、改期、帳號停用、媒體回收」，
// 再從 GET /admin/audit-logs 查到正確的 actor、時間與必要差異；紀錄（含資料表原始內容）不含敏感憑證

type Row = Record<string, unknown>

function rows(body: unknown): Row[] {
  const data = readPath(body, 'data')
  if (!Array.isArray(data)) throw new Error(`預期 data 為陣列：${JSON.stringify(body)}`)
  return data.filter((item): item is Row => typeof item === 'object' && item !== null)
}

describe('QA O01：真實操作的操作紀錄', () => {
  let t: TestApp
  let supervisor: Actor
  let admin: Actor

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    supervisor = await loginActor(t, 'SUPERVISOR', '林主管')
    admin = await loginActor(t, 'ADMIN', '陳管理員')
  })

  function expectRecent(row: Row | undefined, startedAt: number): void {
    const createdAt = new Date(String(row?.createdAt)).getTime()
    expect(createdAt).toBeGreaterThanOrEqual(startedAt - 1_000)
    expect(createdAt).toBeLessThanOrEqual(Date.now() + 1_000)
  }

  it('O01 發布、改期、停用帳號、回收媒體：actor、時間與差異正確', async () => {
    const startedAt = Date.now()

    // 發布（主管）
    const entry = await createPublished(supervisor.content, 'service', servicePayload({ name: '補運祭改' }), uniqueSlug('svc'))
    const published = await supervisor.agent
      .get(`${API}/admin/audit-logs`)
      .query({ resourceId: entry.id, category: 'content' })
      .expect(200)
    const publishRow = rows(published.body).find((row) => row.action === 'content.published')
    expect(publishRow).toMatchObject({
      category: 'content',
      resourceType: 'content_entry',
      resourceId: entry.id,
      actor: { id: supervisor.user.id, displayName: '林主管' },
      changes: { revisionNo: { from: null, to: 1 } },
    })
    expect(readPath(publishRow, 'requestId')).toEqual(expect.any(String))
    expectRecent(publishRow, startedAt)

    // 改期（一般管理員）
    const serviceId = await enableBooking(t.prisma, entry.id)
    const fromSlot = await createSlot(t.prisma, [serviceId], { daysAhead: 3 })
    const toSlot = await createSlot(t.prisma, [serviceId], { daysAhead: 4 })
    const booked = await t
      .http()
      .post(`${API}/appointments`)
      .set('Origin', t.config.http.appOrigin)
      .set('Idempotency-Key', randomUUID())
      .send({ serviceId, slotId: fromSlot, participantName: '王小明', phone: '0912-345-678', note: '請下午聯絡' })
      .expect(201)
    const appointment = await t.prisma.appointment.findUniqueOrThrow({ where: { reference: readString(booked.body, 'data', 'reference') } })
    await admin.agent
      .patch(`${API}/admin/appointments/${appointment.id}/reschedule`)
      .send({ expectedVersion: 1, serviceId, slotId: toSlot, reason: '信眾來電改期' })
      .expect(200)
    const timeline = await admin.agent
      .get(`${API}/admin/audit-logs`)
      .query({ category: 'appointment', resourceId: appointment.id })
      .expect(200)
    const rescheduled = rows(timeline.body).find((row) => row.action === 'appointment.rescheduled')
    expect(rescheduled).toMatchObject({
      category: 'appointment',
      resourceType: 'appointment',
      actor: { id: admin.user.id, displayName: '陳管理員' },
      changes: { reason: '信眾來電改期' },
    })
    const fromSlotRow = await t.prisma.appointmentSlot.findUniqueOrThrow({ where: { id: fromSlot } })
    const toSlotRow = await t.prisma.appointmentSlot.findUniqueOrThrow({ where: { id: toSlot } })
    expect(readPath(rescheduled, 'changes', 'slot', 'from', 'startsAt')).toBe(fromSlotRow.startsAt.toISOString())
    expect(readPath(rescheduled, 'changes', 'slot', 'to', 'startsAt')).toBe(toSlotRow.startsAt.toISOString())
    expectRecent(rescheduled, startedAt)
    // 預約時間軸不帶申請人個資
    const timelineText = JSON.stringify(timeline.body)
    for (const personal of ['王小明', '0912345678', '請下午聯絡']) expect(timelineText).not.toContain(personal)

    // 停用帳號（主管）
    const target = await createAdminUser(t.prisma, { role: 'ADMIN', displayName: '被停用者' })
    await supervisor.agent.patch(`${API}/admin/users/${target.id}`).send({ status: 'DISABLED' }).expect(200)
    const account = await supervisor.agent
      .get(`${API}/admin/audit-logs`)
      .query({ category: 'account', resourceId: target.id })
      .expect(200)
    const disabled = rows(account.body).find((row) => row.action === 'admin_user.disabled')
    expect(disabled).toMatchObject({
      resourceType: 'admin_user',
      actor: { id: supervisor.user.id, displayName: '林主管' },
      changes: { status: { from: 'ACTIVE', to: 'DISABLED' } },
    })
    expectRecent(disabled, startedAt)
    // 一般管理員看不到帳號類紀錄
    await admin.agent.get(`${API}/admin/audit-logs`).query({ category: 'account' }).expect(403)

    // 回收媒體（主管；一般管理員不可回收，見 M04）
    const mediaId = await createMedia(t)
    expect((await trashMedia(admin.agent, mediaId)).status).toBe(403)
    const trashed = await trashMedia(supervisor.agent, mediaId)
    expect(trashed.status).toBe(200)
    const media = await admin.agent.get(`${API}/admin/audit-logs`).query({ category: 'media', resourceId: mediaId }).expect(200)
    const trashRow = rows(media.body).find((row) => row.action === 'media.trashed')
    expect(trashRow).toMatchObject({ resourceType: 'media_asset', actor: { id: supervisor.user.id, displayName: '林主管' } })
    expect(readPath(trashRow, 'changes', 'trashedAt', 'from')).toBeNull()
    expect(readPath(trashRow, 'changes', 'trashedAt', 'to')).toEqual(expect.any(String))
    expectRecent(trashRow, startedAt)

    // 依操作者篩選：一般管理員只有登入與改期；主管的發布、停用、回收都在
    const byAdmin = await supervisor.agent
      .get(`${API}/admin/audit-logs`)
      .query({ actorId: admin.user.id, pageSize: 100 })
      .expect(200)
    expect(rows(byAdmin.body).map((row) => row.action).sort()).toEqual(['appointment.rescheduled', 'auth.login'])
    const bySupervisor = await supervisor.agent
      .get(`${API}/admin/audit-logs`)
      .query({ actorId: supervisor.user.id, pageSize: 100 })
      .expect(200)
    expect(rows(bySupervisor.body).map((row) => row.action)).toEqual(
      expect.arrayContaining(['content.published', 'admin_user.disabled', 'media.trashed', 'auth.login']),
    )
  })

  it('O01 邀請、重設密碼、變更密碼、登入後：紀錄與資料表都不含密碼、雜湊、token、Cookie 或 CSRF token', async () => {
    // 邀請 → 接受
    const email = uniqueEmail('qa-o01')
    const invited = await supervisor.agent.post(`${API}/admin/users`).send({ email, displayName: '新同工' }).expect(201)
    const userId = readString(invited.body, 'data', 'id')
    const inviteToken = extractToken(await waitForMail(email), t.config.http.appOrigin, '/admin/accept-invite')
    await (await accountGuest(t)).post(`${API}/auth/accept-invite`).send({ token: inviteToken, newPassword: NEW_PASSWORD }).expect(204)

    // 忘記密碼 → 重設
    await (await accountGuest(t)).post(`${API}/auth/forgot-password`).send({ email }).expect(202)
    await t.app.get(AccountService).whenIdle()
    const resetToken = extractToken(await waitForMail(email, 2), t.config.http.appOrigin, '/admin/reset-password')
    const resetPassword = 'reset passphrase for qa 2026'
    await (await accountGuest(t)).post(`${API}/auth/reset-password`).send({ token: resetToken, newPassword: resetPassword }).expect(204)

    // 登入 → 本人變更密碼（變更前先記下目前所有 session id，確認不會寫進紀錄）
    const self = await loginAs(t, { email, password: resetPassword })
    const resetHash = (await t.prisma.adminUser.findUniqueOrThrow({ where: { id: userId } })).passwordHash
    const sessionIds = (await t.prisma.adminSession.findMany({ select: { sid: true } })).map((session) => session.sid)
    expect(sessionIds.length).toBeGreaterThanOrEqual(3)
    const changedPassword = 'changed passphrase for qa 2026'
    await self.agent.post(`${API}/auth/change-password`).send({ currentPassword: resetPassword, newPassword: changedPassword }).expect(204)
    const changedHash = (await t.prisma.adminUser.findUniqueOrThrow({ where: { id: userId } })).passwordHash

    const secrets = [
      DEFAULT_TEST_PASSWORD,
      NEW_PASSWORD,
      resetPassword,
      changedPassword,
      inviteToken,
      resetToken,
      '$argon2',
      supervisor.csrfToken,
      admin.csrfToken,
      self.csrfToken,
      ...sessionIds,
      ...[resetHash, changedHash].filter((hash): hash is string => hash !== null),
    ]

    const listing = await supervisor.agent.get(`${API}/admin/audit-logs`).query({ pageSize: 100 }).expect(200)
    const actions = rows(listing.body).map((row) => row.action)
    expect(actions).toEqual(
      expect.arrayContaining([
        'admin_user.invited',
        'auth.invite_accepted',
        'auth.password_reset_requested',
        'auth.password_reset',
        'auth.password_changed',
        'auth.login',
      ]),
    )
    const raw = JSON.stringify(await t.prisma.auditLog.findMany())
    const listed = JSON.stringify(listing.body)
    // 邀請紀錄只留遮蔽後的 email（帳號本身已保存完整 email）
    const invitedRow = rows(listing.body).find((row) => row.action === 'admin_user.invited')
    expect(readPath(invitedRow, 'changes', 'email', 'to')).toBe(`q***@${email.split('@')[1] ?? ''}`)
    secrets.push(email)
    for (const secret of secrets) {
      expect(listed, `audit-logs 回應含敏感值`).not.toContain(secret)
      expect(raw, `audit_logs 資料表含敏感值`).not.toContain(secret)
    }
  })
})
