import type { Response } from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CSRF_HEADER } from '../../src/modules/auth/auth.constants'
import { createTestApp, DEFAULT_TEST_PASSWORD, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  ADMIN_CONTENT,
  type Actor,
  contentAudits,
  createEntry,
  createPublished,
  eventPayload,
  expectError,
  expectStatus,
  guestAgent,
  insertSingleton,
  loginActor,
  priestPayload,
  publicGet,
  readArray,
  readNumber,
  saveDraftOk,
  siteSettingsPayload,
  uniqueSlug,
  versionOf,
} from './support'

// C02：ADMIN 不能發布、下架、封存、還原、發布排序；SUPERVISOR 可完成流程並留紀錄。
// 另含：未登入 401、CSRF、狀態轉換與不合法轉換、送審標記、audit 不含敏感資料

describe('C02：權限、狀態轉換與操作紀錄', () => {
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
    supervisor = await loginActor(t, 'SUPERVISOR', '主管甲')
    admin = await loginActor(t, 'ADMIN', '管理員乙')
  })

  async function entryState(id: string): Promise<{ publishedRevisionId: string | null; archivedAt: Date | null; draftVersion: number }> {
    return t.prisma.contentEntry.findUniqueOrThrow({
      where: { id },
      select: { publishedRevisionId: true, archivedAt: true, draftVersion: true },
    })
  }

  it('C02 ADMIN 可建立、儲存草稿、送審、預覽與查看版本', async () => {
    const created = await createEntry(admin.content, 'event', eventPayload(), uniqueSlug('c02'))
    const saved = await saveDraftOk(admin.content, 'event', created.id, {
      expectedVersion: created.version,
      payload: eventPayload({ title: '管理員草稿' }),
    })
    expectStatus(await admin.content.submit('event', created.id, saved), 200)
    expectStatus(await admin.content.preview('event', created.id), 200)
    expectStatus(await admin.content.revisions('event', created.id), 200)
    expectStatus(await admin.content.detail('event', created.id), 200)
    expectStatus(await admin.content.list('event'), 200)
  })

  it('C02 ADMIN 呼叫發布、下架、封存、解除封存、還原、發布排序都回 403，資料不變', async () => {
    const draft = await createEntry(supervisor.content, 'event', eventPayload({ title: '待發布' }), uniqueSlug('c02'))
    expectError(await admin.content.publish('event', draft.id, draft.version), 403, 'FORBIDDEN')
    expect((await entryState(draft.id)).publishedRevisionId).toBeNull()

    const published = await createPublished(supervisor.content, 'event', eventPayload({ title: '已發布' }), uniqueSlug('c02'))
    const before = await entryState(published.id)
    expectError(
      await admin.content.unpublish('event', published.id, { expectedVersion: published.version, reason: '測試' }),
      403,
      'FORBIDDEN',
    )
    expectError(await admin.content.archive('event', published.id, { expectedVersion: published.version }), 403, 'FORBIDDEN')
    expectError(await admin.content.restore('event', published.id, published.version, published.revisionId), 403, 'FORBIDDEN')
    expectError(
      await admin.content.publishOrder('event', [{ id: published.id, expectedVersion: published.version }]),
      403,
      'FORBIDDEN',
    )
    expect(await entryState(published.id)).toEqual(before)

    // 已封存的項目：ADMIN 不能解除封存
    const archived = await supervisor.content.archive('event', draft.id, { expectedVersion: draft.version, reason: '測試封存' })
    expectStatus(archived, 200)
    expectError(await admin.content.unarchive('event', draft.id, versionOf(archived)), 403, 'FORBIDDEN')
    expect((await entryState(draft.id)).archivedAt).not.toBeNull()
  })

  it('C02 SUPERVISOR 完成 草稿 → 送審 → 發布 → 下架 → 封存 → 解除封存 → 還原 → 再發布，每一步留紀錄', async () => {
    const slug = uniqueSlug('c02')
    const created = await createEntry(admin.content, 'event', eventPayload({ title: '流程活動' }), slug)

    // 一般管理員送審
    const submitted = await admin.content.submit('event', created.id, created.version)
    expectStatus(submitted, 200)
    expect(readPath(submitted.body, 'data', 'review', 'requestedVersion')).toBe(versionOf(submitted))
    expect(readPath(submitted.body, 'data', 'review', 'requestedBy', 'id')).toBe(admin.user.id)
    const pending = await supervisor.content.list('event', { pendingReview: 'true' })
    expectStatus(pending, 200)
    expect(readArray(pending.body, 'data').map((item) => readPath(item, 'id'))).toContain(created.id)

    // 主管發布
    const published = await supervisor.content.publish('event', created.id, versionOf(submitted))
    expectStatus(published, 200)
    expect(readPath(published.body, 'data', 'status')).toBe('PUBLISHED')
    const firstRevisionId = String(readPath(published.body, 'data', 'entry', 'published', 'revisionId'))
    let version = readNumber(published.body, 'data', 'entry', 'draftVersion')
    // 發布後清除送審標記，待審清單不再列出
    expect(readPath(published.body, 'data', 'entry', 'review')).toBeNull()
    const pendingAfter = await supervisor.content.list('event', { pendingReview: 'true' })
    expect(readArray(pendingAfter.body, 'data').map((item) => readPath(item, 'id'))).not.toContain(created.id)
    expectStatus(await publicGet(t, `events/${slug}`), 200)

    // 下架：版本保留、公開 404
    const unpublished = await supervisor.content.unpublish('event', created.id, { expectedVersion: version, reason: '  活動資訊需更正 ' })
    expectStatus(unpublished, 200)
    expect(readPath(unpublished.body, 'data', 'published')).toBeNull()
    version = versionOf(unpublished)
    expectError(await publicGet(t, `events/${slug}`), 404, 'NOT_FOUND')

    // 封存
    const archived = await supervisor.content.archive('event', created.id, { expectedVersion: version, reason: '活動取消' })
    expectStatus(archived, 200)
    expect(readPath(archived.body, 'data', 'archivedAt')).not.toBeNull()
    version = versionOf(archived)
    const defaultList = await supervisor.content.list('event')
    expect(readArray(defaultList.body, 'data').map((item) => readPath(item, 'id'))).not.toContain(created.id)
    const archivedList = await supervisor.content.list('event', { archived: 'true' })
    expect(readArray(archivedList.body, 'data').map((item) => readPath(item, 'id'))).toContain(created.id)

    // 解除封存：回到草稿，不直接公開
    const unarchived = await supervisor.content.unarchive('event', created.id, version)
    expectStatus(unarchived, 200)
    expect(readPath(unarchived.body, 'data', 'archivedAt')).toBeNull()
    expect(readPath(unarchived.body, 'data', 'published')).toBeNull()
    version = versionOf(unarchived)
    expectError(await publicGet(t, `events/${slug}`), 404, 'NOT_FOUND')

    // 還原第一個公開版本為新草稿，再發布
    const restored = await supervisor.content.restore('event', created.id, version, firstRevisionId)
    expectStatus(restored, 200)
    version = versionOf(restored)
    const republished = await supervisor.content.publish('event', created.id, version)
    expectStatus(republished, 200)
    expectStatus(await publicGet(t, `events/${slug}`), 200)

    // 每一步都有主管的紀錄；不同動作各自可辨識
    // 資料庫只有這一筆內容，所有內容紀錄都屬於它
    const audits = await contentAudits(t.prisma)
    const supervisorActions = audits.filter((row) => row.actorId === supervisor.user.id).map((row) => row.action)
    expect(supervisorActions).toContain('content.published')
    for (const action of supervisorActions) expect(action.startsWith('content.')).toBe(true)
    // 發布兩次、下架、封存、解除封存、還原，至少 6 筆主管紀錄且動作種類至少 5 種
    expect(supervisorActions.length).toBeGreaterThanOrEqual(6)
    expect(new Set(supervisorActions).size).toBeGreaterThanOrEqual(5)
    const adminActions = audits.filter((row) => row.actorId === admin.user.id).map((row) => row.action)
    expect(adminActions.length).toBeGreaterThanOrEqual(1)
    const publishedAudit = audits.find((row) => row.action === 'content.published')
    // 原因去除前後空白後寫入紀錄
    expect(readPath(audits.find((row) => row.action === 'content.unpublished')?.changes, 'reason')).toBe('活動資訊需更正')
    expect(readPath(audits.find((row) => row.action === 'content.archived')?.changes, 'reason')).toBe('活動取消')
    expect(publishedAudit?.resourceType).toBe('content_entry')
    expect(publishedAudit?.resourceId).toBe(created.id)
  })

  async function submitThenEdit(): Promise<{ id: string; edited: Response }> {
    const created = await createEntry(admin.content, 'priest', priestPayload(), uniqueSlug('c02'))
    const submitted = await admin.content.submit('priest', created.id, created.version)
    expectStatus(submitted, 200)
    const edited = await admin.content.saveDraft('priest', created.id, {
      expectedVersion: versionOf(submitted),
      payload: priestPayload({ name: '修改後姓名' }),
    })
    expectStatus(edited, 200)
    return { id: created.id, edited }
  }

  // 依 implementation-plan §8（主控裁定）：送審後再編輯，送審標記清為 null；「需要重新送審」的提示由前端處理
  it('C02 送審後再次編輯，送審標記清為 null，不出現在待審清單與待審計數', async () => {
    const { id, edited } = await submitThenEdit()
    expect(readPath(edited.body, 'data', 'review')).toBeNull()
    const detail = await admin.content.detail('priest', id)
    expectStatus(detail, 200)
    expect(readPath(detail.body, 'data', 'review')).toBeNull()
    const list = await admin.content.list('priest')
    const item = readArray(list.body, 'data').find((row) => readPath(row, 'id') === id)
    expect(readPath(item, 'reviewPending')).toBe(false)
    const pending = await admin.content.list('priest', { pendingReview: 'true' })
    expectStatus(pending, 200)
    expect(readArray(pending.body, 'data').map((row) => readPath(row, 'id'))).not.toContain(id)
    expect(readNumber(pending.body, 'meta', 'total')).toBe(0)
    const row = await t.prisma.contentEntry.findUniqueOrThrow({
      where: { id },
      select: { reviewRequestedVersion: true, reviewRequestedById: true, reviewRequestedAt: true },
    })
    expect(row).toEqual({ reviewRequestedVersion: null, reviewRequestedById: null, reviewRequestedAt: null })
  })

  it('C02 不合法的狀態轉換回 INVALID_TRANSITION', async () => {
    // 從未發布 → 下架
    const draft = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('c02'))
    expectError(
      await supervisor.content.unpublish('event', draft.id, { expectedVersion: draft.version, reason: '測試' }),
      409,
      'INVALID_TRANSITION',
    )
    // 未封存 → 解除封存
    expectError(await supervisor.content.unarchive('event', draft.id, draft.version), 409, 'INVALID_TRANSITION')

    // 已封存 → 再封存、發布、儲存草稿
    const archived = await supervisor.content.archive('event', draft.id, { expectedVersion: draft.version, reason: '測試' })
    expectStatus(archived, 200)
    const version = versionOf(archived)
    expectError(await supervisor.content.archive('event', draft.id, { expectedVersion: version }), 409, 'INVALID_TRANSITION')
    expectError(await supervisor.content.publish('event', draft.id, version), 409, 'INVALID_TRANSITION')
    expect((await entryState(draft.id)).publishedRevisionId).toBeNull()

    // 單筆內容不能新增、下架、封存
    expectError(await supervisor.content.create('site-settings', {}), 409, 'INVALID_TRANSITION')
    const settingsId = await insertSingleton(t.prisma, 'SITE_SETTINGS', siteSettingsPayload())
    const settings = await supervisor.content.publish('site-settings', settingsId, await supervisor.content.version('site-settings', settingsId))
    expectStatus(settings, 200)
    const settingsVersion = readNumber(settings.body, 'data', 'entry', 'draftVersion')
    expectError(
      await supervisor.content.unpublish('site-settings', settingsId, { expectedVersion: settingsVersion, reason: '測試' }),
      409,
      'INVALID_TRANSITION',
    )
    expectError(await supervisor.content.archive('site-settings', settingsId, { expectedVersion: settingsVersion }), 409, 'INVALID_TRANSITION')
    expect((await entryState(settingsId)).publishedRevisionId).not.toBeNull()
  })

  it('C02 下架必須填原因', async () => {
    const published = await createPublished(supervisor.content, 'event', eventPayload(), uniqueSlug('c02'))
    const response = await supervisor.agent
      .post(`${ADMIN_CONTENT}/event/${published.id}/unpublish`)
      .send({ expectedVersion: published.version })
    expectError(response, 400, 'VALIDATION_ERROR')
    expect(readPath(response.body, 'error', 'fieldErrors', 'reason')).toEqual(['請填寫原因'])
    // 只有空白也算沒填
    const blank = await supervisor.agent
      .post(`${ADMIN_CONTENT}/event/${published.id}/unpublish`)
      .send({ expectedVersion: published.version, reason: '  \n ' })
    expectError(blank, 400, 'VALIDATION_ERROR')
    expect(readPath(blank.body, 'error', 'fieldErrors', 'reason')).toEqual(['請填寫原因'])
    const tooLong = await supervisor.agent
      .post(`${ADMIN_CONTENT}/event/${published.id}/unpublish`)
      .send({ expectedVersion: published.version, reason: '因'.repeat(301) })
    expectError(tooLong, 400, 'VALIDATION_ERROR')
    expect(readPath(tooLong.body, 'error', 'fieldErrors', 'reason')).toEqual(['原因不可超過 300 字'])
    expect((await entryState(published.id)).publishedRevisionId).not.toBeNull()
  })

  it('C02 未登入呼叫後台內容端點回 401', async () => {
    const published = await createPublished(supervisor.content, 'event', eventPayload(), uniqueSlug('c02'))
    const guest = await guestAgent(t)
    const requests: Array<Promise<Response>> = [
      guest.get(`${ADMIN_CONTENT}/event`),
      guest.get(`${ADMIN_CONTENT}/event/${published.id}`),
      guest.get(`${ADMIN_CONTENT}/event/${published.id}/preview`),
      guest.get(`${ADMIN_CONTENT}/event/${published.id}/revisions`),
      guest.post(`${ADMIN_CONTENT}/event`).send({ payload: eventPayload() }),
      guest.put(`${ADMIN_CONTENT}/event/${published.id}/draft`).send({ expectedVersion: published.version, payload: eventPayload() }),
      guest.post(`${ADMIN_CONTENT}/event/${published.id}/publish`).send({ expectedVersion: published.version }),
      guest.post(`${ADMIN_CONTENT}/event/${published.id}/unpublish`).send({ expectedVersion: published.version, reason: 'x' }),
      guest.post(`${ADMIN_CONTENT}/event/${published.id}/restore`).send({ expectedVersion: published.version, revisionId: published.revisionId }),
    ]
    for (const response of await Promise.all(requests)) expectError(response, 401, 'UNAUTHENTICATED')
    expect((await entryState(published.id)).draftVersion).toBe(published.version)
  })

  it('C02 已登入但 CSRF token 錯誤或來源不符時，變更請求回 403 CSRF_INVALID', async () => {
    const draft = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('c02'))
    const wrongToken = await supervisor.agent
      .post(`${ADMIN_CONTENT}/event/${draft.id}/publish`)
      .set(CSRF_HEADER, 'not-the-session-token')
      .send({ expectedVersion: draft.version })
    expectError(wrongToken, 403, 'CSRF_INVALID')
    const wrongOrigin = await supervisor.agent
      .put(`${ADMIN_CONTENT}/event/${draft.id}/draft`)
      .set('Origin', 'https://evil.example')
      .send({ expectedVersion: draft.version, payload: eventPayload({ title: '跨站寫入' }) })
    expectError(wrongOrigin, 403, 'CSRF_INVALID')
    const state = await entryState(draft.id)
    expect(state.publishedRevisionId).toBeNull()
    expect(state.draftVersion).toBe(draft.version)
  })

  it('C02 內容操作紀錄不含密碼、token、cookie 或 session', async () => {
    const created = await createEntry(admin.content, 'event', eventPayload(), uniqueSlug('c02'))
    const saved = await saveDraftOk(admin.content, 'event', created.id, { expectedVersion: created.version, payload: eventPayload({ title: '改標題' }) })
    const published = await supervisor.content.publish('event', created.id, saved)
    expectStatus(published, 200)
    const unpublished = await supervisor.content.unpublish('event', created.id, {
      expectedVersion: readNumber(published.body, 'data', 'entry', 'draftVersion'),
      reason: '下架原因',
    })
    expectStatus(unpublished, 200)

    const users = await t.prisma.adminUser.findMany({ select: { passwordHash: true } })
    const audits = await contentAudits(t.prisma)
    expect(audits.length).toBeGreaterThanOrEqual(4)
    for (const row of audits) {
      const text = JSON.stringify(row.changes ?? null)
      expect(text).not.toContain(DEFAULT_TEST_PASSWORD)
      expect(text).not.toContain(supervisor.csrfToken)
      expect(text).not.toContain(admin.csrfToken)
      for (const user of users) if (user.passwordHash !== null) expect(text).not.toContain(user.passwordHash)
      expect(text).not.toMatch(/"(password|passwordHash|token|csrfToken|cookie|session|sid)"\s*:/i)
      expect(row.actorId === supervisor.user.id || row.actorId === admin.user.id).toBe(true)
    }
  })
})
