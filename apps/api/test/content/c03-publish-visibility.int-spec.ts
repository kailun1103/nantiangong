import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  type Actor,
  createEntry,
  createPublished,
  eventPayload,
  expectError,
  expectStatus,
  hasFieldError,
  loginActor,
  priestPayload,
  publicGet,
  readArray,
  readNumber,
  saveDraftOk,
  servicePayload,
  uniqueSlug,
  versionOf,
} from './support'

// C03（API 部分）：發布後下一個公開請求即為新內容（含 SEO 欄位），下架後 404；slug 發布後固定。
// SSR HTML、sitemap 由 E2E 驗證

describe('C03：發布即生效、下架 404、slug 固定', () => {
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

  it('C03 發布新版後，下一個公開請求即回新標題與 SEO；回應為 no-store', async () => {
    const slug = uniqueSlug('c03')
    const first = await createPublished(
      supervisor.content,
      'event',
      eventPayload({ title: '第一版', seo: { title: '第一版 SEO', description: '第一版描述', ogImage: null } }),
      slug,
    )
    const before = await publicGet(t, `events/${slug}`)
    expectStatus(before, 200)
    expect(readPath(before.body, 'data', 'title')).toBe('第一版')
    expect(readPath(before.body, 'data', 'seo', 'title')).toBe('第一版 SEO')
    expect(String(before.headers['cache-control'])).toContain('no-store')

    const saved = await saveDraftOk(supervisor.content, 'event', first.id, {
      expectedVersion: first.version,
      payload: eventPayload({ title: '第二版', seo: { title: '第二版 SEO', description: '第二版描述', ogImage: null } }),
    })
    const published = await supervisor.content.publish('event', first.id, saved)
    expectStatus(published, 200)
    expect(readNumber(published.body, 'data', 'revisionNo')).toBeGreaterThan(first.revisionNo)

    const after = await publicGet(t, `events/${slug}`)
    expectStatus(after, 200)
    expect(readPath(after.body, 'data', 'title')).toBe('第二版')
    expect(readPath(after.body, 'data', 'seo', 'title')).toBe('第二版 SEO')
    expect(readPath(after.body, 'data', 'seo', 'description')).toBe('第二版描述')
    expect(JSON.stringify(after.body)).not.toContain('第一版')
  })

  it('C03 下架後公開詳細回 404、列表不再出現；服務、道長同樣適用', async () => {
    const eventSlug = uniqueSlug('c03')
    const event = await createPublished(supervisor.content, 'event', eventPayload({ title: '將下架活動' }), eventSlug)
    const serviceSlug = uniqueSlug('c03')
    const service = await createPublished(supervisor.content, 'service', servicePayload({ name: '將下架服務' }), serviceSlug)
    const priest = await createPublished(supervisor.content, 'priest', priestPayload({ name: '將下架道長' }), uniqueSlug('c03'))

    expectStatus(await publicGet(t, `events/${eventSlug}`), 200)
    expectStatus(await publicGet(t, `services/${serviceSlug}`), 200)

    for (const [kind, entry] of [
      ['event', event],
      ['service', service],
      ['priest', priest],
    ] as const) {
      const response = await supervisor.content.unpublish(kind, entry.id, { expectedVersion: entry.version, reason: '測試下架' })
      expectStatus(response, 200)
    }

    expectError(await publicGet(t, `events/${eventSlug}`), 404, 'NOT_FOUND')
    expectError(await publicGet(t, `services/${serviceSlug}`), 404, 'NOT_FOUND')
    const events = await publicGet(t, 'events')
    expect(JSON.stringify(events.body)).not.toContain('將下架活動')
    const services = await publicGet(t, 'services')
    expect(readArray(services.body, 'data')).toHaveLength(0)
    const priests = await publicGet(t, 'priests')
    expect(readArray(priests.body, 'data')).toHaveLength(0)

    // 版本仍保留
    const revisions = await supervisor.content.revisions('event', event.id)
    expect(readArray(revisions.body, 'data').map((row) => readPath(row, 'id'))).toContain(event.revisionId)
  })

  it('C03 未修改的內容再發布回「已是目前版本」，不產生新版本', async () => {
    const published = await createPublished(supervisor.content, 'event', eventPayload(), uniqueSlug('c03'))
    const before = await supervisor.content.revisions('event', published.id)
    const again = await supervisor.content.publish('event', published.id, published.version)
    expectStatus(again, 200)
    expect(readPath(again.body, 'data', 'status')).toBe('UNCHANGED')
    expect(readPath(again.body, 'data', 'revisionNo')).toBe(published.revisionNo)
    const after = await supervisor.content.revisions('event', published.id)
    expect(readNumber(after.body, 'meta', 'total')).toBe(readNumber(before.body, 'meta', 'total'))
  })

  it('C03 發布後舊畫面的 expectedVersion 失效（發布會遞增 draftVersion）', async () => {
    const created = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('c03'))
    const published = await supervisor.content.publish('event', created.id, created.version)
    expectStatus(published, 200)
    expect(readNumber(published.body, 'data', 'entry', 'draftVersion')).toBeGreaterThan(created.version)
    expectError(
      await supervisor.content.saveDraft('event', created.id, { expectedVersion: created.version, payload: eventPayload({ title: '舊畫面' }) }),
      409,
      'EDIT_CONFLICT',
    )
  })

  it('C03 slug 在從未發布前可修改；發布後固定（下架後仍固定），標題仍可修改', async () => {
    const created = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('c03'))
    const newSlug = uniqueSlug('c03-renamed')
    const renamed = await supervisor.content.saveDraft('event', created.id, {
      expectedVersion: created.version,
      payload: eventPayload(),
      slug: newSlug,
    })
    expectStatus(renamed, 200)
    expect(readPath(renamed.body, 'data', 'slug')).toBe(newSlug)
    expect(readPath(renamed.body, 'data', 'slugEditable')).toBe(true)

    const published = await supervisor.content.publish('event', created.id, versionOf(renamed))
    expectStatus(published, 200)
    expect(readPath(published.body, 'data', 'entry', 'slugEditable')).toBe(false)
    let version = readNumber(published.body, 'data', 'entry', 'draftVersion')

    const locked = await supervisor.content.saveDraft('event', created.id, {
      expectedVersion: version,
      payload: eventPayload({ title: '標題可改' }),
      slug: uniqueSlug('c03-locked'),
    })
    expect([400, 409]).toContain(locked.status)
    if (locked.status === 400) expect(hasFieldError(locked.body, 'slug')).toBe(true)
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: created.id }, select: { slug: true } })
    expect(row.slug).toBe(newSlug)

    // 標題可改（不帶 slug）
    version = await saveDraftOk(supervisor.content, 'event', created.id, { expectedVersion: version, payload: eventPayload({ title: '標題可改' }) })

    // 下架後仍不可改 slug
    const unpublished = await supervisor.content.unpublish('event', created.id, { expectedVersion: version, reason: '測試' })
    expectStatus(unpublished, 200)
    expect(readPath(unpublished.body, 'data', 'slugEditable')).toBe(false)
    const stillLocked = await supervisor.content.saveDraft('event', created.id, {
      expectedVersion: versionOf(unpublished),
      payload: eventPayload(),
      slug: uniqueSlug('c03-after'),
    })
    expect([400, 409]).toContain(stillLocked.status)
    const after = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: created.id }, select: { slug: true } })
    expect(after.slug).toBe(newSlug)
  })
})
