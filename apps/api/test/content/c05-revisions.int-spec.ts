import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  type Actor,
  createPublished,
  eventPayload,
  expectError,
  expectStatus,
  loginActor,
  publicGet,
  publishEntry,
  readArray,
  readNumber,
  saveDraftOk,
  uniqueSlug,
  versionOf,
} from './support'

// C05：restore 只改工作草稿，重新發布才生效；舊版本仍可查看、不被覆寫

describe('C05：版本還原', () => {
  let t: TestApp
  let supervisor: Actor

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    supervisor = await loginActor(t, 'SUPERVISOR')
  })

  async function snapshot(revisionId: string) {
    return t.prisma.contentRevision.findUniqueOrThrow({
      where: { id: revisionId },
      select: { id: true, revisionNo: true, payload: true, createdAt: true, createdById: true },
    })
  }

  it('C05 還原舊版本只改工作草稿；公開仍是目前版本；重新發布後才生效並建立新版本，歷史快照不變', async () => {
    const slug = uniqueSlug('c05')
    const v1 = await createPublished(supervisor.content, 'event', eventPayload({ title: '版本一' }), slug)
    const saved = await saveDraftOk(supervisor.content, 'event', v1.id, { expectedVersion: v1.version, payload: eventPayload({ title: '版本二' }) })
    const v2 = await publishEntry(supervisor.content, 'event', v1.id, saved)
    expect(v2.revisionNo).toBeGreaterThan(v1.revisionNo)
    const v1Before = await snapshot(v1.revisionId)
    const v2Before = await snapshot(v2.revisionId)
    const countBefore = await t.prisma.contentRevision.count({ where: { entryId: v1.id } })

    const restored = await supervisor.content.restore('event', v1.id, v2.version, v1.revisionId)
    expectStatus(restored, 200)
    expect(readPath(restored.body, 'data', 'draft', 'title')).toBe('版本一')
    expect(readNumber(restored.body, 'data', 'draftVersion')).toBeGreaterThan(v2.version)
    // 公開指標不變
    expect(readPath(restored.body, 'data', 'published', 'revisionId')).toBe(v2.revisionId)
    expect(readPath(restored.body, 'data', 'hasUnpublishedChanges')).toBe(true)
    const publicBefore = await publicGet(t, `events/${slug}`)
    expect(readPath(publicBefore.body, 'data', 'title')).toBe('版本二')

    // 重新發布：公開變成版本一的內容，並建立新的版本（不重用、不覆寫舊快照）
    const republished = await publishEntry(supervisor.content, 'event', v1.id, versionOf(restored))
    expect(republished.revisionId).not.toBe(v1.revisionId)
    expect(republished.revisionNo).toBeGreaterThan(v2.revisionNo)
    const publicAfter = await publicGet(t, `events/${slug}`)
    expect(readPath(publicAfter.body, 'data', 'title')).toBe('版本一')

    expect(await snapshot(v1.revisionId)).toEqual(v1Before)
    expect(await snapshot(v2.revisionId)).toEqual(v2Before)
    expect(await t.prisma.contentRevision.count({ where: { entryId: v1.id } })).toBeGreaterThan(countBefore)
  })

  it('C05 版本清單與單一版本快照可查看；還原後舊版本仍可查看與預覽', async () => {
    const v1 = await createPublished(supervisor.content, 'event', eventPayload({ title: '最初' }), uniqueSlug('c05'))
    const saved = await saveDraftOk(supervisor.content, 'event', v1.id, { expectedVersion: v1.version, payload: eventPayload({ title: '其次' }) })
    const v2 = await publishEntry(supervisor.content, 'event', v1.id, saved)

    const list = await supervisor.content.revisions('event', v1.id)
    expectStatus(list, 200)
    const rows = readArray(list.body, 'data')
    const ids = rows.map((row) => readPath(row, 'id'))
    expect(ids).toContain(v1.revisionId)
    expect(ids).toContain(v2.revisionId)
    // 新到舊
    const numbers = rows.map((row) => readNumber(row, 'revisionNo'))
    expect([...numbers].sort((a, b) => b - a)).toEqual(numbers)
    const current = rows.find((row) => readPath(row, 'id') === v2.revisionId)
    expect(readPath(current, 'isPublished')).toBe(true)
    expect(readPath(current, 'createdBy', 'id')).toBe(supervisor.user.id)

    const restored = await supervisor.content.restore('event', v1.id, v2.version, v1.revisionId)
    expectStatus(restored, 200)

    const oldSnapshot = await supervisor.content.revision('event', v1.id, v1.revisionId)
    expectStatus(oldSnapshot, 200)
    expect(readPath(oldSnapshot.body, 'data', 'payload', 'title')).toBe('最初')
    const newerSnapshot = await supervisor.content.revision('event', v1.id, v2.revisionId)
    expect(readPath(newerSnapshot.body, 'data', 'payload', 'title')).toBe('其次')
    const preview = await supervisor.content.preview('event', v1.id, v2.revisionId)
    expectStatus(preview, 200)
    expect(readPath(preview.body, 'data', 'event', 'title')).toBe('其次')
  })

  it('C05 還原其他內容的版本回 404，草稿不變', async () => {
    const a = await createPublished(supervisor.content, 'event', eventPayload({ title: '甲' }), uniqueSlug('c05'))
    const b = await createPublished(supervisor.content, 'event', eventPayload({ title: '乙' }), uniqueSlug('c05'))
    expectError(await supervisor.content.restore('event', a.id, a.version, b.revisionId), 404, 'NOT_FOUND')
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: a.id }, select: { draftVersion: true, draftPayload: true } })
    expect(row.draftVersion).toBe(a.version)
    expect(readPath(row.draftPayload, 'title')).toBe('甲')
  })
})
