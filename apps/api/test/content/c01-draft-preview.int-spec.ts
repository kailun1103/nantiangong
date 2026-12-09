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
  readArray,
  readNumber,
  saveDraftOk,
  uniqueSlug,
  versionOf,
} from './support'

// C01：編輯已公開活動並 autosave，匿名 API 仍是舊版本；已登入預覽顯示新稿

describe('C01：草稿與公開版本分離、登入預覽', () => {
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
    supervisor = await loginActor(t, 'SUPERVISOR')
    admin = await loginActor(t, 'ADMIN')
  })

  it('C01 已公開活動 autosave 新標題後，匿名列表與詳細仍是舊版本，預覽顯示新稿', async () => {
    const slug = uniqueSlug('c01')
    const published = await createPublished(supervisor.content, 'event', eventPayload({ title: '舊標題法會', summary: '舊摘要' }), slug)

    // 一般管理員 autosave（checkpoint=false）
    const saved = await admin.content.saveDraft('event', published.id, {
      expectedVersion: published.version,
      payload: eventPayload({ title: '新標題法會', summary: '新摘要' }),
    })
    expectStatus(saved, 200)
    expect(readPath(saved.body, 'data', 'draft', 'title')).toBe('新標題法會')
    expect(readPath(saved.body, 'data', 'published', 'payload', 'title')).toBe('舊標題法會')
    expect(readPath(saved.body, 'data', 'hasUnpublishedChanges')).toBe(true)

    // 匿名詳細與列表仍是舊版本，草稿文字不外洩
    const detail = await publicGet(t, `events/${slug}`)
    expectStatus(detail, 200)
    expect(readPath(detail.body, 'data', 'title')).toBe('舊標題法會')
    expect(readPath(detail.body, 'data', 'summary')).toBe('舊摘要')
    expect(JSON.stringify(detail.body)).not.toContain('新標題法會')

    const list = await publicGet(t, 'events')
    expectStatus(list, 200)
    const upcoming = readArray(list.body, 'data', 'upcoming')
    expect(upcoming.map((item) => readPath(item, 'title'))).toEqual(['舊標題法會'])
    expect(JSON.stringify(list.body)).not.toContain('新摘要')

    // 已登入預覽：工作草稿
    const preview = await admin.content.preview('event', published.id)
    expectStatus(preview, 200)
    expect(readPath(preview.body, 'data', 'revisionId')).toBeNull()
    expect(readPath(preview.body, 'data', 'event', 'title')).toBe('新標題法會')
    expect(readPath(preview.body, 'data', 'event', 'summary')).toBe('新摘要')
    expect(String(preview.headers['cache-control'])).toContain('no-store')
    expect(String(preview.headers['x-robots-tag'])).toContain('noindex')

    // 指定 revisionId 預覽保留版本（目前公開版本）
    const previewPublished = await admin.content.preview('event', published.id, published.revisionId)
    expectStatus(previewPublished, 200)
    expect(readPath(previewPublished.body, 'data', 'revisionId')).toBe(published.revisionId)
    expect(readPath(previewPublished.body, 'data', 'event', 'title')).toBe('舊標題法會')
  })

  it('C01 autosave 只更新工作草稿、不建立版本；明確儲存（checkpoint）才建立版本，兩者都不影響公開內容', async () => {
    const slug = uniqueSlug('c01')
    const published = await createPublished(supervisor.content, 'event', eventPayload({ title: '原始標題' }), slug)
    const before = await supervisor.content.revisions('event', published.id)
    expectStatus(before, 200)
    const revisionCount = readNumber(before.body, 'meta', 'total')

    const autosaved = await saveDraftOk(admin.content, 'event', published.id, {
      expectedVersion: published.version,
      payload: eventPayload({ title: '自動儲存標題' }),
    })
    expect(autosaved).toBeGreaterThan(published.version)
    const afterAutosave = await supervisor.content.revisions('event', published.id)
    expect(readNumber(afterAutosave.body, 'meta', 'total')).toBe(revisionCount)

    const checkpoint = await admin.content.saveDraft('event', published.id, {
      expectedVersion: autosaved,
      payload: eventPayload({ title: '明確儲存標題' }),
      checkpoint: true,
    })
    expectStatus(checkpoint, 200)
    const afterCheckpoint = await supervisor.content.revisions('event', published.id)
    expect(readNumber(afterCheckpoint.body, 'meta', 'total')).toBe(revisionCount + 1)

    // checkpoint 版本不是公開版本，公開內容不變
    const detail = await publicGet(t, `events/${slug}`)
    expectStatus(detail, 200)
    expect(readPath(detail.body, 'data', 'title')).toBe('原始標題')
    const entry = await supervisor.content.detail('event', published.id)
    expect(readPath(entry.body, 'data', 'published', 'revisionId')).toBe(published.revisionId)
  })

  it('C01 從未發布的草稿：匿名 404，登入預覽可看', async () => {
    const slug = uniqueSlug('c01')
    const created = await admin.content.create('event', { slug, payload: eventPayload({ title: '尚未發布的活動' }) })
    expectStatus(created, 201)
    const id = String(readPath(created.body, 'data', 'id'))
    expect(versionOf(created)).toBeGreaterThanOrEqual(1)

    expectError(await publicGet(t, `events/${slug}`), 404, 'NOT_FOUND')
    const list = await publicGet(t, 'events')
    expectStatus(list, 200)
    expect(JSON.stringify(list.body)).not.toContain('尚未發布的活動')

    const preview = await admin.content.preview('event', id)
    expectStatus(preview, 200)
    expect(readPath(preview.body, 'data', 'event', 'title')).toBe('尚未發布的活動')
  })

  it('C01 預覽指定其他內容的 revisionId 回 404', async () => {
    const first = await createPublished(supervisor.content, 'event', eventPayload({ title: '活動甲' }), uniqueSlug('c01'))
    const second = await createPublished(supervisor.content, 'event', eventPayload({ title: '活動乙' }), uniqueSlug('c01'))
    expectError(await admin.content.preview('event', first.id, second.revisionId), 404, 'NOT_FOUND')
  })
})
