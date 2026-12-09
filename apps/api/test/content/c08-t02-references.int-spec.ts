import type { Response } from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  type Actor,
  createEntry,
  createMedia,
  createPublished,
  deityPayload,
  eventPayload,
  expectError,
  expectStatus,
  homePayload,
  imageRef,
  isSuccess,
  type JsonObject,
  loginActor,
  priestPayload,
  publicGet,
  publishEntry,
  publishSingletons,
  readArray,
  readNumber,
  saveDraftOk,
  servicePayload,
  templePayload,
  trashMedia,
  uniqueSlug,
  versionOf,
} from './support'

// C08：同時發布引用與下架被引用內容，不產生失效的公開關聯；單筆核心設定不能整筆下架。
// T02：分類、排序、精選引用依發布流程生效；有公開引用時不能下架／封存。
// 另含內容端的媒體引用規則：引用中的媒體不可回收、未就緒的媒體不可發布

describe('C08／T02：內容與媒體引用', () => {
  let t: TestApp
  let supervisor: Actor
  let otherSupervisor: Actor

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
  })

  async function publishedPayload(id: string): Promise<unknown> {
    const row = await t.prisma.contentEntry.findUniqueOrThrow({
      where: { id },
      select: { publishedRevision: { select: { payload: true } } },
    })
    return row.publishedRevision?.payload ?? null
  }

  async function isPublished(id: string): Promise<boolean> {
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id }, select: { publishedRevisionId: true } })
    return row.publishedRevisionId !== null
  }

  it('C08 同時「發布引用道長的首頁」與「下架該道長」：只有一方成功，最終沒有失效的公開關聯', async () => {
    const site = await publishSingletons(t, supervisor.content)
    let homeVersion = site.home.version
    for (let round = 0; round < 5; round += 1) {
      const priest = await createPublished(supervisor.content, 'priest', priestPayload({ name: `道長${round}` }), uniqueSlug('priest'))
      homeVersion = await saveDraftOk(supervisor.content, 'home', site.home.id, {
        expectedVersion: homeVersion,
        payload: homePayload({ featuredPriestIds: [priest.id] }),
      })

      const [publishHome, unpublishPriest]: Response[] = await Promise.all([
        supervisor.content.publish('home', site.home.id, homeVersion),
        otherSupervisor.content.unpublish('priest', priest.id, { expectedVersion: priest.version, reason: '併發測試' }),
      ])
      const outcomes = `home=${publishHome.status} ${JSON.stringify(publishHome.body)}\npriest=${unpublishPriest.status} ${JSON.stringify(unpublishPriest.body)}`
      expect([isSuccess(publishHome), isSuccess(unpublishPriest)].filter(Boolean), outcomes).toHaveLength(1)
      if (isSuccess(publishHome)) {
        expectError(unpublishPriest, 409, 'CONTENT_IN_USE')
        homeVersion = readNumber(publishHome.body, 'data', 'entry', 'draftVersion')
      } else {
        expectError(publishHome, 422, 'PUBLISH_BLOCKED')
        homeVersion = await supervisor.content.version('home', site.home.id)
      }

      // 不變式：公開首頁引用的道長一定是已發布狀態
      const homePublished = await publishedPayload(site.home.id)
      const featured = readPath(homePublished, 'featuredPriestIds')
      const featuredIds = Array.isArray(featured) ? featured.map(String) : []
      for (const id of featuredIds) expect(await isPublished(id), outcomes).toBe(true)
      const publicSite = await publicGet(t, 'site')
      expectStatus(publicSite, 200)
      for (const item of readArray(publicSite.body, 'data', 'home', 'featuredPriests')) {
        expect(await isPublished(String(readPath(item, 'id')))).toBe(true)
      }

      // 下一輪前把首頁精選清空並發布，避免累積引用
      homeVersion = await saveDraftOk(supervisor.content, 'home', site.home.id, { expectedVersion: homeVersion, payload: homePayload() })
      const reset = await publishEntry(supervisor.content, 'home', site.home.id, homeVersion)
      homeVersion = reset.version
    }
  })

  it('C08 單筆核心設定（首頁、宮廟、網站資訊）不能整筆下架或封存，官網仍可載入', async () => {
    const site = await publishSingletons(t, supervisor.content)
    for (const [kind, entry] of [
      ['home', site.home],
      ['temple', site.temple],
      ['site-settings', site.settings],
    ] as const) {
      expectError(await supervisor.content.unpublish(kind, entry.id, { expectedVersion: entry.version, reason: '測試' }), 409, 'INVALID_TRANSITION')
      expectError(await supervisor.content.archive(kind, entry.id, { expectedVersion: entry.version, reason: '測試' }), 409, 'INVALID_TRANSITION')
      expect(await isPublished(entry.id)).toBe(true)
    }
    expectStatus(await publicGet(t, 'site'), 200)
  })

  it('T02 主祀神明被已發布的宮廟資料引用時，下架與封存回 CONTENT_IN_USE 並列出來源', async () => {
    const deity = await createPublished(supervisor.content, 'deity', deityPayload({ name: '文衡聖帝', category: 'MAIN', statueCount: 5, ancestralTemple: '台南漚汪文衡殿' }), uniqueSlug('deity'))
    const site = await publishSingletons(t, supervisor.content, { temple: templePayload({ mainDeityId: deity.id }) })
    expect(site.temple.revisionNo).toBeGreaterThanOrEqual(1)

    const impact = await supervisor.content.impact('deity', deity.id)
    expectStatus(impact, 200)
    const impactRefs = readArray(impact.body, 'data', 'publicReferences')
    expect(impactRefs.map((ref) => readPath(ref, 'entryId'))).toContain(site.temple.id)

    const unpublish = await supervisor.content.unpublish('deity', deity.id, { expectedVersion: deity.version, reason: '測試' })
    expectError(unpublish, 409, 'CONTENT_IN_USE')
    const references = readArray(unpublish.body, 'error', 'references')
    expect(references.some((ref) => readPath(ref, 'entryId') === site.temple.id && readPath(ref, 'fieldPath') === 'mainDeityId')).toBe(true)
    // 單筆內容的來源說明不重複種類與標題
    expect(references.map((ref) => readPath(ref, 'label'))).toEqual(['宮廟資料的主祀神明'])
    expect(readPath(unpublish.body, 'error', 'message')).toContain('宮廟資料的主祀神明。')
    expectError(await supervisor.content.archive('deity', deity.id, { expectedVersion: deity.version }), 409, 'CONTENT_IN_USE')
    expect(await isPublished(deity.id)).toBe(true)

    // 公開的主祀資料（祖廟、奉祀數量）取自神明
    const publicSite = await publicGet(t, 'site')
    expect(readPath(publicSite.body, 'data', 'temple', 'mainDeity', 'ancestralTemple')).toBe('台南漚汪文衡殿')
    expect(readPath(publicSite.body, 'data', 'temple', 'mainDeity', 'statueCount')).toBe(5)
  })

  it('T02 只被草稿引用（公開版本未引用）時可以下架；首頁精選服務被公開引用時不可下架', async () => {
    const site = await publishSingletons(t, supervisor.content)
    const priest = await createPublished(supervisor.content, 'priest', priestPayload(), uniqueSlug('priest'))
    const service = await createPublished(supervisor.content, 'service', servicePayload(), uniqueSlug('svc'))

    // 首頁公開版本精選服務；草稿另外加入道長（未發布）
    let homeVersion = await saveDraftOk(supervisor.content, 'home', site.home.id, {
      expectedVersion: site.home.version,
      payload: homePayload({ featuredServiceIds: [service.id] }),
    })
    homeVersion = (await publishEntry(supervisor.content, 'home', site.home.id, homeVersion)).version
    await saveDraftOk(supervisor.content, 'home', site.home.id, {
      expectedVersion: homeVersion,
      payload: homePayload({ featuredServiceIds: [service.id], featuredPriestIds: [priest.id] }),
    })

    expectStatus(await supervisor.content.unpublish('priest', priest.id, { expectedVersion: priest.version, reason: '只有草稿引用' }), 200)
    const blocked = await supervisor.content.unpublish('service', service.id, { expectedVersion: service.version, reason: '測試' })
    expectError(blocked, 409, 'CONTENT_IN_USE')
    expect(readArray(blocked.body, 'error', 'references').some((ref) => readPath(ref, 'entryId') === site.home.id)).toBe(true)
    expect(readArray(blocked.body, 'error', 'references').map((ref) => readPath(ref, 'label'))).toEqual(['首頁的精選服務'])
  })

  it('T02 首頁精選未發布的道長時不能發布（PUBLISH_BLOCKED），公開首頁不變', async () => {
    const site = await publishSingletons(t, supervisor.content)
    const draftPriest = await createEntry(supervisor.content, 'priest', priestPayload({ name: '未發布道長' }), uniqueSlug('priest'))
    const homeVersion = await saveDraftOk(supervisor.content, 'home', site.home.id, {
      expectedVersion: site.home.version,
      payload: homePayload({ featuredPriestIds: [draftPriest.id] }),
    })
    expectError(await supervisor.content.publish('home', site.home.id, homeVersion), 422, 'PUBLISH_BLOCKED')
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: site.home.id }, select: { publishedRevisionId: true } })
    expect(row.publishedRevisionId).toBe(site.home.revisionId)
    const publicSite = await publicGet(t, 'site')
    expect(JSON.stringify(publicSite.body)).not.toContain('未發布道長')
  })

  it('T02 調整神明分類與排序只改草稿，發布後才生效', async () => {
    const first = await createPublished(supervisor.content, 'deity', deityPayload({ name: '神明甲', category: 'COMPANION', sortOrder: 0 }), uniqueSlug('deity'))
    const second = await createPublished(supervisor.content, 'deity', deityPayload({ name: '神明乙', category: 'COMPANION', sortOrder: 1 }), uniqueSlug('deity'))

    const recategorized = await saveDraftOk(supervisor.content, 'deity', first.id, {
      expectedVersion: first.version,
      payload: deityPayload({ name: '神明甲', category: 'GUARDIAN', sortOrder: 0 }),
    })
    let deities = await publicGet(t, 'deities')
    expect(readArray(deities.body, 'data', 'companions').map((d) => readPath(d, 'name'))).toEqual(['神明甲', '神明乙'])
    expect(readArray(deities.body, 'data', 'guardians')).toHaveLength(0)

    await publishEntry(supervisor.content, 'deity', first.id, recategorized)
    deities = await publicGet(t, 'deities')
    expect(readArray(deities.body, 'data', 'companions').map((d) => readPath(d, 'name'))).toEqual(['神明乙'])
    expect(readArray(deities.body, 'data', 'guardians').map((d) => readPath(d, 'name'))).toEqual(['神明甲'])

    // 排序：草稿改順序不影響公開；發布排序後才生效
    const third = await createPublished(supervisor.content, 'deity', deityPayload({ name: '神明丙', category: 'COMPANION', sortOrder: 2 }), uniqueSlug('deity'))
    const secondDraft = await saveDraftOk(supervisor.content, 'deity', second.id, {
      expectedVersion: second.version,
      payload: deityPayload({ name: '神明乙', category: 'COMPANION', sortOrder: 9 }),
    })
    deities = await publicGet(t, 'deities')
    expect(readArray(deities.body, 'data', 'companions').map((d) => readPath(d, 'name'))).toEqual(['神明乙', '神明丙'])
    const ordered = await supervisor.content.publishOrder('deity', [
      { id: third.id, expectedVersion: third.version },
      { id: second.id, expectedVersion: secondDraft },
    ])
    expectStatus(ordered, 200)
    deities = await publicGet(t, 'deities')
    expect(readArray(deities.body, 'data', 'companions').map((d) => readPath(d, 'name'))).toEqual(['神明丙', '神明乙'])
  })

  it('C08 媒體：被草稿或公開版本引用的圖片不能回收（MEDIA_IN_USE）', async () => {
    const mediaId = await createMedia(t)
    const created = await createEntry(supervisor.content, 'event', eventPayload({ cover: imageRef(mediaId) }), uniqueSlug('c08'))
    expectError(await trashMedia(supervisor.agent, mediaId), 409, 'MEDIA_IN_USE')

    const published = await publishEntry(supervisor.content, 'event', created.id, created.version)
    // 草稿移除圖片，但公開版本仍引用
    await saveDraftOk(supervisor.content, 'event', created.id, { expectedVersion: published.version, payload: eventPayload({ cover: null }) })
    expectError(await trashMedia(supervisor.agent, mediaId), 409, 'MEDIA_IN_USE')
    const media = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId }, select: { trashedAt: true } })
    expect(media.trashedAt).toBeNull()
  })

  it('C08 媒體：長文 mediaImage 引用同樣受保護', async () => {
    const mediaId = await createMedia(t)
    const description: JsonObject = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: '說明' }] }, { type: 'mediaImage', attrs: { mediaId, alt: '內文圖', caption: null } }],
    }
    const created = await createEntry(supervisor.content, 'event', eventPayload({ description }), uniqueSlug('c08'))
    expect(versionOf(await supervisor.content.detail('event', created.id))).toBe(created.version)
    expectError(await trashMedia(supervisor.agent, mediaId), 409, 'MEDIA_IN_USE')
  })

  it('C08 媒體：引用未處理完成的圖片不能發布，公開狀態不變', async () => {
    const mediaId = await createMedia(t)
    const created = await createEntry(supervisor.content, 'event', eventPayload({ cover: imageRef(mediaId) }), uniqueSlug('c08'))
    await t.prisma.mediaAsset.update({ where: { id: mediaId }, data: { status: 'PROCESSING' } })

    const response = await supervisor.content.publish('event', created.id, created.version)
    expect([409, 422], JSON.stringify(response.body)).toContain(response.status)
    expect(['MEDIA_NOT_READY', 'PUBLISH_BLOCKED']).toContain(readPath(response.body, 'error', 'code'))
    expect(await isPublished(created.id)).toBe(false)

    const check = await supervisor.content.publishCheck('event', created.id)
    expectStatus(check, 200)
    expect(readPath(check.body, 'data', 'ok')).toBe(false)
    expect(readArray(check.body, 'data', 'issues').some((issue) => readPath(issue, 'category') === 'MEDIA')).toBe(true)
  })

  it('C08 媒體：已回收的圖片不能放進草稿或發布', async () => {
    const mediaId = await createMedia(t)
    const created = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('c08'))
    expectStatus(await trashMedia(supervisor.agent, mediaId), 200)
    const response = await supervisor.content.saveDraft('event', created.id, {
      expectedVersion: created.version,
      payload: eventPayload({ cover: imageRef(mediaId) }),
    })
    expectError(response, 409, 'MEDIA_NOT_READY')
    expect(await t.prisma.contentMediaRef.count({ where: { mediaId } })).toBe(0)
  })

  it('C08 媒體併發：同時把圖片放進草稿與回收圖片，最終不會有引用指向已回收的圖片', async () => {
    for (let round = 0; round < 5; round += 1) {
      const mediaId = await createMedia(t)
      const created = await createEntry(supervisor.content, 'event', eventPayload(), uniqueSlug('c08'))
      const [save, trash]: Response[] = await Promise.all([
        supervisor.content.saveDraft('event', created.id, { expectedVersion: created.version, payload: eventPayload({ cover: imageRef(mediaId) }) }),
        trashMedia(otherSupervisor.agent, mediaId),
      ])
      const outcomes = `save=${save.status} ${JSON.stringify(save.body)}\ntrash=${trash.status} ${JSON.stringify(trash.body)}`
      expect([isSuccess(save), isSuccess(trash)].filter(Boolean), outcomes).toHaveLength(1)
      const media = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId }, select: { trashedAt: true } })
      const refs = await t.prisma.contentMediaRef.count({ where: { mediaId } })
      if (media.trashedAt !== null) expect(refs, outcomes).toBe(0)
      else expect(refs, outcomes).toBeGreaterThan(0)
    }
  })
})
