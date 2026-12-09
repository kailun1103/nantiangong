import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  ADMIN_CONTENT,
  type Actor,
  createEntry,
  createMedia,
  eventPayload,
  expectError,
  expectStatus,
  imageRef,
  loginActor,
  mediaFile,
  publishEntry,
  readNumber,
  uniqueSlug,
} from './support'

// C07（API 部分）：未登入預覽／草稿媒體遭拒；後台回應不可被共享快取；登出後不能繼續操作。
// 前端私人 Query cache 的清除由 E2E 驗證

describe('C07：預覽與草稿媒體的存取控制', () => {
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

  it('C07 未登入預覽回 401（含指定 revisionId）', async () => {
    const created = await createEntry(supervisor.content, 'event', eventPayload({ title: '機密草稿' }), uniqueSlug('c07'))
    const published = await publishEntry(supervisor.content, 'event', created.id, created.version)
    const anonymous = await t.http().get(`${ADMIN_CONTENT}/event/${created.id}/preview`)
    expectError(anonymous, 401, 'UNAUTHENTICATED')
    expect(JSON.stringify(anonymous.body)).not.toContain('機密草稿')
    const withRevision = await t.http().get(`${ADMIN_CONTENT}/event/${created.id}/preview`).query({ revisionId: published.revisionId })
    expectError(withRevision, 401, 'UNAUTHENTICATED')
    expectError(await t.http().get(`${ADMIN_CONTENT}/event/${created.id}`), 401, 'UNAUTHENTICATED')
  })

  it('C07 後台內容與預覽回應為 no-store；預覽另有 noindex', async () => {
    const created = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('c07'))
    for (const response of [
      await supervisor.content.detail('event', created.id),
      await supervisor.content.list('event'),
      await supervisor.content.revisions('event', created.id),
      await supervisor.content.preview('event', created.id),
    ]) {
      expectStatus(response, 200)
      expect(String(response.headers['cache-control'])).toContain('no-store')
      expect(String(response.headers['cache-control'])).not.toContain('public')
    }
    const preview = await supervisor.content.preview('event', created.id)
    expect(String(preview.headers['x-robots-tag'])).toContain('noindex')
  })

  it('C07 只被草稿引用的圖片：匿名拒絕、登入可看；發布後匿名可看；下架後匿名再次拒絕', async () => {
    const mediaId = await createMedia(t, { files: true })
    const created = await createEntry(supervisor.content, 'event', eventPayload({ cover: imageRef(mediaId) }), uniqueSlug('c07'))

    expectStatus(await mediaFile(t.http(), mediaId), 404)
    const asAdmin = await mediaFile(supervisor.agent, mediaId)
    expectStatus(asAdmin, 200)
    expect(String(asAdmin.headers['cache-control'] ?? '')).not.toContain('public')

    const published = await publishEntry(supervisor.content, 'event', created.id, created.version)
    expectStatus(await mediaFile(t.http(), mediaId), 200)

    const unpublished = await supervisor.content.unpublish('event', created.id, { expectedVersion: published.version, reason: '測試' })
    expectStatus(unpublished, 200)
    expectStatus(await mediaFile(t.http(), mediaId), 404)
  })

  it('C07 公開版本換成新圖後，舊圖只剩歷史版本引用，匿名不可再取得', async () => {
    const oldMedia = await createMedia(t, { files: true })
    const newMedia = await createMedia(t, { files: true })
    const created = await createEntry(supervisor.content, 'event', eventPayload({ cover: imageRef(oldMedia) }), uniqueSlug('c07'))
    const first = await publishEntry(supervisor.content, 'event', created.id, created.version)
    expectStatus(await mediaFile(t.http(), oldMedia), 200)

    const saved = await supervisor.content.saveDraft('event', created.id, {
      expectedVersion: first.version,
      payload: eventPayload({ cover: imageRef(newMedia) }),
    })
    expectStatus(saved, 200)
    // 草稿換圖：公開仍是舊圖，新圖尚未公開
    expectStatus(await mediaFile(t.http(), oldMedia), 200)
    expectStatus(await mediaFile(t.http(), newMedia), 404)

    await publishEntry(supervisor.content, 'event', created.id, readNumber(saved.body, 'data', 'draftVersion'))
    expectStatus(await mediaFile(t.http(), newMedia), 200)
    expectStatus(await mediaFile(t.http(), oldMedia), 404)
  })

  it('C07 登出後同一 agent 不能再預覽或儲存', async () => {
    const created = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('c07'))
    expectStatus(await supervisor.content.preview('event', created.id), 200)
    const logout = await supervisor.agent.post('/api/v1/auth/logout').send({})
    expect([200, 204]).toContain(logout.status)
    expectError(await supervisor.content.preview('event', created.id), 401, 'UNAUTHENTICATED')
    expectError(await supervisor.content.detail('event', created.id), 401, 'UNAUTHENTICATED')
    const save = await supervisor.content.saveDraft('event', created.id, { expectedVersion: created.version, payload: eventPayload({ title: '登出後' }) })
    expect([401, 403]).toContain(save.status)
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: created.id }, select: { draftPayload: true } })
    expect(readPath(row.draftPayload, 'title')).not.toBe('登出後')
  })
})
