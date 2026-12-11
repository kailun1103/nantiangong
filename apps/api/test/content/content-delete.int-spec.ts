import { randomUUID } from 'node:crypto'
import type { Response } from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  ADMIN_CONTENT,
  type Actor,
  bookingServiceOf,
  createEntry,
  createMedia,
  createPublished,
  createSlot,
  deityPayload,
  eventPayload,
  expectError,
  expectStatus,
  homePayload,
  imageRef,
  insertSingleton,
  isSuccess,
  loginActor,
  priestPayload,
  publishSingletons,
  readArray,
  saveDraftOk,
  servicePayload,
  trashMedia,
  uniqueSlug,
  versionOf,
} from './support'

// 永久刪除從未發布過的內容：只限主管；發布過、單筆內容、仍被目前草稿或公開版本引用、
// 已有預約時段或紀錄的服務都不能刪；只在其他內容舊版本出現的引用一併移除

describe('永久刪除從未發布的內容', () => {
  let t: TestApp
  let supervisor: Actor
  let otherSupervisor: Actor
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
    otherSupervisor = await loginActor(t, 'SUPERVISOR', '主管乙')
    admin = await loginActor(t, 'ADMIN')
  })

  async function exists(id: string): Promise<boolean> {
    return (await t.prisma.contentEntry.findUnique({ where: { id }, select: { id: true } })) !== null
  }

  async function deletedAudit(id: string) {
    return t.prisma.auditLog.findMany({ where: { action: 'content.deleted', resourceId: id } })
  }

  it('主管刪除從未發布的活動：回 204，列表與詳細都找不到，版本與引用紀錄一併刪除並留操作紀錄', async () => {
    const mediaId = await createMedia(t)
    const slug = uniqueSlug('del')
    const created = await createEntry(supervisor.content, 'event', eventPayload({ title: '待刪除的活動' }), slug)
    // 存一個版本並引用圖片：草稿與版本都有媒體引用
    const version = await saveDraftOk(supervisor.content, 'event', created.id, {
      expectedVersion: created.version,
      payload: eventPayload({ title: '待刪除的活動', cover: imageRef(mediaId) }),
      checkpoint: true,
    })
    expect(await t.prisma.contentRevision.count({ where: { entryId: created.id } })).toBe(1)
    expect(await t.prisma.contentMediaRef.count({ where: { entryId: created.id } })).toBe(2)
    expectError(await trashMedia(supervisor.agent, mediaId), 409, 'MEDIA_IN_USE')

    const removed = await supervisor.content.remove('event', created.id, version)
    expectStatus(removed, 204)
    expect(removed.text).toBe('')

    expectError(await supervisor.content.detail('event', created.id), 404, 'NOT_FOUND')
    expectError(await supervisor.content.revisions('event', created.id), 404, 'NOT_FOUND')
    const list = await supervisor.content.list('event')
    expectStatus(list, 200)
    expect(readArray(list.body, 'data').map((item) => readPath(item, 'id'))).not.toContain(created.id)
    const archivedList = await supervisor.content.list('event', { archived: 'true' })
    expect(readArray(archivedList.body, 'data').map((item) => readPath(item, 'id'))).not.toContain(created.id)

    expect(await exists(created.id)).toBe(false)
    expect(await t.prisma.contentRevision.count({ where: { entryId: created.id } })).toBe(0)
    expect(await t.prisma.contentMediaRef.count({ where: { entryId: created.id } })).toBe(0)
    expect(await t.prisma.contentEntryRef.count({ where: { OR: [{ entryId: created.id }, { targetEntryId: created.id }] } })).toBe(0)

    const audits = await deletedAudit(created.id)
    expect(audits).toHaveLength(1)
    expect(audits[0]?.actorId).toBe(supervisor.user.id)
    expect(audits[0]?.resourceType).toBe('content_entry')
    expect(audits[0]?.changes).toEqual({ kind: 'EVENT', slug, title: '待刪除的活動', revisionCount: 1 })

    // 只被刪除項目使用的圖片變成未使用，可以移到回收區
    expectStatus(await trashMedia(supervisor.agent, mediaId), 200)
  })

  it('ADMIN 刪除回 403，資料不變', async () => {
    const created = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('del'))
    expectError(await admin.content.remove('event', created.id, created.version), 403, 'FORBIDDEN')
    expect(await exists(created.id)).toBe(true)
    expect(await deletedAudit(created.id)).toHaveLength(0)
  })

  it('expectedVersion 不一致回 409 EDIT_CONFLICT 並附伺服器目前狀態；缺少 expectedVersion 回 400', async () => {
    const created = await createEntry(supervisor.content, 'priest', priestPayload(), uniqueSlug('del'))
    const conflict = await supervisor.content.remove('priest', created.id, created.version + 1)
    expectError(conflict, 409, 'EDIT_CONFLICT')
    expect(readPath(conflict.body, 'error', 'current', 'id')).toBe(created.id)
    expect(readPath(conflict.body, 'error', 'current', 'draftVersion')).toBe(created.version)

    expectError(await supervisor.agent.delete(`${ADMIN_CONTENT}/priest/${created.id}`), 400, 'VALIDATION_ERROR')
    expect(await exists(created.id)).toBe(true)
  })

  it('不存在或種類不符回 404', async () => {
    expectError(await supervisor.content.remove('event', randomUUID(), 1), 404, 'NOT_FOUND')
    const created = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('del'))
    expectError(await supervisor.content.remove('priest', created.id, created.version), 404, 'NOT_FOUND')
    expect(await exists(created.id)).toBe(true)
  })

  it('已發布或曾經發布（已下架）的內容回 409 INVALID_TRANSITION，請改用下架或封存', async () => {
    const published = await createPublished(supervisor.content, 'event', eventPayload({ title: '已發布' }), uniqueSlug('del'))
    const blocked = await supervisor.content.remove('event', published.id, published.version)
    expectError(blocked, 409, 'INVALID_TRANSITION')
    expect(readPath(blocked.body, 'error', 'message')).toBe('已發布過的內容不能刪除，請改用下架或封存')
    expect(await exists(published.id)).toBe(true)

    const unpublished = await supervisor.content.unpublish('event', published.id, { expectedVersion: published.version, reason: '測試下架' })
    expectStatus(unpublished, 200)
    expectError(await supervisor.content.remove('event', published.id, versionOf(unpublished)), 409, 'INVALID_TRANSITION')

    // 下架後再封存仍不可刪
    const archived = await supervisor.content.archive('event', published.id, { expectedVersion: versionOf(unpublished) })
    expectStatus(archived, 200)
    expectError(await supervisor.content.remove('event', published.id, versionOf(archived)), 409, 'INVALID_TRANSITION')
    expect(await exists(published.id)).toBe(true)
  })

  it('已封存但從未發布的內容可以刪除', async () => {
    const created = await createEntry(supervisor.content, 'deity', deityPayload({ name: '封存的神明' }), uniqueSlug('del'))
    const archived = await supervisor.content.archive('deity', created.id, { expectedVersion: created.version, reason: '不需要了' })
    expectStatus(archived, 200)
    expectStatus(await supervisor.content.remove('deity', created.id, versionOf(archived)), 204)
    expect(await exists(created.id)).toBe(false)
  })

  it('單筆內容（首頁、宮廟、網站資訊）不可刪除', async () => {
    const site = await publishSingletons(t, supervisor.content)
    for (const [kind, entry, label] of [
      ['home', site.home, '首頁'],
      ['temple', site.temple, '宮廟資料'],
      ['site-settings', site.settings, '網站資訊'],
    ] as const) {
      const blocked = await supervisor.content.remove(kind, entry.id, entry.version)
      expectError(blocked, 409, 'INVALID_TRANSITION')
      expect(readPath(blocked.body, 'error', 'message')).toBe(`${label}是固定的單筆內容，不可刪除`)
      expectError(await supervisor.content.remove(kind, 'singleton', entry.version), 409, 'INVALID_TRANSITION')
      expect(await exists(entry.id)).toBe(true)
    }
  })

  it('被首頁目前草稿或目前公開版本引用的道長回 409 CONTENT_IN_USE 並列出來源', async () => {
    const site = await publishSingletons(t, supervisor.content)
    const priest = await createEntry(supervisor.content, 'priest', priestPayload({ name: '被引用的道長' }), uniqueSlug('del'))
    let homeVersion = await saveDraftOk(supervisor.content, 'home', site.home.id, {
      expectedVersion: site.home.version,
      payload: homePayload({ featuredPriestIds: [priest.id] }),
    })

    const blocked = await supervisor.content.remove('priest', priest.id, priest.version)
    expectError(blocked, 409, 'CONTENT_IN_USE')
    expect(readArray(blocked.body, 'error', 'references')).toEqual([
      { entryId: site.home.id, kind: 'HOME', title: '首頁', fieldPath: 'featuredPriestIds.0', label: '首頁的精選道長（草稿）' },
    ])
    expect(readPath(blocked.body, 'error', 'fieldErrors', 'references')).toEqual(['首頁的精選道長（草稿）'])
    expect(readPath(blocked.body, 'error', 'message')).toBe('此內容仍被其他內容引用：首頁的精選道長（草稿）。請先移除引用再刪除')
    expect(await exists(priest.id)).toBe(true)

    // 公開版本的引用也擋。正常流程無法發布引用未發布內容的首頁，這裡直接寫入引用紀錄模擬
    homeVersion = await saveDraftOk(supervisor.content, 'home', site.home.id, { expectedVersion: homeVersion, payload: homePayload() })
    await t.prisma.contentEntryRef.create({
      data: { entryId: site.home.id, scope: 'REVISION', revisionId: site.home.revisionId, fieldPath: 'featuredPriestIds.0', targetEntryId: priest.id },
    })
    const blockedByPublished = await supervisor.content.remove('priest', priest.id, priest.version)
    expectError(blockedByPublished, 409, 'CONTENT_IN_USE')
    expect(readPath(blockedByPublished.body, 'error', 'fieldErrors', 'references')).toEqual(['首頁的精選道長（公開版本）'])
    expect(await exists(priest.id)).toBe(true)
    expect(homeVersion).toBeGreaterThan(site.home.version)
  })

  it('只被首頁舊版本引用的道長可以刪除：舊版本的引用紀錄移除、快照不變；還原該版本時要求重新選擇，預覽不出錯', async () => {
    const site = await publishSingletons(t, supervisor.content)
    const priest = await createEntry(supervisor.content, 'priest', priestPayload({ name: '舊版精選道長' }), uniqueSlug('del'))
    let homeVersion = await saveDraftOk(supervisor.content, 'home', site.home.id, {
      expectedVersion: site.home.version,
      payload: homePayload({ featuredPriestIds: [priest.id] }),
      checkpoint: true,
    })
    const oldRevision = await t.prisma.contentRevision.findFirstOrThrow({
      where: { entryId: site.home.id, source: 'CHECKPOINT' },
      orderBy: { revisionNo: 'desc' },
      select: { id: true },
    })
    homeVersion = await saveDraftOk(supervisor.content, 'home', site.home.id, { expectedVersion: homeVersion, payload: homePayload() })
    expect(await t.prisma.contentEntryRef.count({ where: { targetEntryId: priest.id } })).toBe(1)

    expectStatus(await supervisor.content.remove('priest', priest.id, priest.version), 204)
    expect(await exists(priest.id)).toBe(false)
    expect(await t.prisma.contentEntryRef.count({ where: { targetEntryId: priest.id } })).toBe(0)
    const snapshot = await t.prisma.contentRevision.findUniqueOrThrow({ where: { id: oldRevision.id }, select: { payload: true } })
    expect(readPath(snapshot.payload, 'featuredPriestIds')).toEqual([priest.id])

    // 舊版本仍可查看與預覽（找不到的精選道長略過）
    expectStatus(await supervisor.content.revision('home', site.home.id, oldRevision.id), 200)
    const preview = await supervisor.content.preview('home', site.home.id, oldRevision.id)
    expectStatus(preview, 200)
    expect(readArray(preview.body, 'data', 'site', 'home', 'featuredPriests')).toEqual([])

    // 還原舊版本：引用已不存在，回欄位錯誤要求重新選擇
    const restored = await supervisor.content.restore('home', site.home.id, homeVersion, oldRevision.id)
    expectError(restored, 400, 'VALIDATION_ERROR')
    expect(readPath(restored.body, 'error', 'fieldErrors', 'payload', 'featuredPriestIds', '0')).toEqual(['請選擇既有的道長'])
    expect(await supervisor.content.version('home', site.home.id)).toBe(homeVersion)
  })

  it('沒有預約時段的服務：連同預約服務一起刪除，紀錄預約服務代碼', async () => {
    const created = await createEntry(supervisor.content, 'service', servicePayload({ name: '待刪除的服務' }), uniqueSlug('svc'))
    const booking = await bookingServiceOf(t.prisma, created.id)
    expectStatus(await supervisor.content.remove('service', created.id, created.version), 204)
    expect(await exists(created.id)).toBe(false)
    expect(await t.prisma.bookingService.findUnique({ where: { id: booking.id } })).toBeNull()
    const audits = await deletedAudit(created.id)
    expect(readPath(audits[0]?.changes, 'bookingCode')).toBe(booking.code)
    expect(readPath(audits[0]?.changes, 'revisionCount')).toBe(0)
  })

  it('已設定預約時段的服務回 409 INVALID_TRANSITION，服務與預約設定保留', async () => {
    const created = await createEntry(supervisor.content, 'service', servicePayload({ name: '有時段的服務' }), uniqueSlug('svc'))
    const booking = await bookingServiceOf(t.prisma, created.id)
    await createSlot(t.prisma, [booking.id])
    const blocked = await supervisor.content.remove('service', created.id, created.version)
    expectError(blocked, 409, 'INVALID_TRANSITION')
    expect(readPath(blocked.body, 'error', 'message')).toBe('此服務已設定預約時段或有預約紀錄，不能刪除，請改用封存')
    expect(await exists(created.id)).toBe(true)
    expect(await t.prisma.bookingService.findUnique({ where: { id: booking.id } })).not.toBeNull()
  })

  it('併發：首頁儲存加入引用與刪除該道長同時進行，只有一方成功，不出現外鍵錯誤', async () => {
    const homeId = await insertSingleton(t.prisma, 'HOME', homePayload())
    let homeVersion = await supervisor.content.version('home', homeId)
    for (let round = 0; round < 5; round += 1) {
      const priest = await createEntry(supervisor.content, 'priest', priestPayload({ name: `道長${round}` }), uniqueSlug('del'))
      const [save, removal]: Response[] = await Promise.all([
        supervisor.content.saveDraft('home', homeId, { expectedVersion: homeVersion, payload: homePayload({ featuredPriestIds: [priest.id] }) }),
        otherSupervisor.content.remove('priest', priest.id, priest.version),
      ])
      const outcomes = `save=${save.status} ${JSON.stringify(save.body)}\nremove=${removal.status} ${JSON.stringify(removal.body)}`
      expect([isSuccess(save), isSuccess(removal)].filter(Boolean), outcomes).toHaveLength(1)
      if (isSuccess(removal)) {
        expectError(save, 400, 'VALIDATION_ERROR')
        expect(readPath(save.body, 'error', 'fieldErrors', 'payload', 'featuredPriestIds', '0'), outcomes).toEqual(['請選擇既有的道長'])
        expect(await exists(priest.id)).toBe(false)
      } else {
        expectError(removal, 409, 'CONTENT_IN_USE')
        homeVersion = versionOf(save)
        homeVersion = await saveDraftOk(supervisor.content, 'home', homeId, { expectedVersion: homeVersion, payload: homePayload() })
      }
      // 首頁草稿引用的內容一定存在
      const refs = await t.prisma.contentEntryRef.findMany({ where: { entryId: homeId, scope: 'DRAFT' }, select: { targetEntryId: true } })
      for (const ref of refs) expect(await exists(ref.targetEntryId), outcomes).toBe(true)
    }
  })
})
