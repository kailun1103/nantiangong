import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addDays, taipeiToday } from '../../src/common/time/taipei-time'
import { createTestApp, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import {
  type Actor,
  bookingServiceOf,
  contentAudits,
  createEntry,
  createMedia,
  createPublished,
  deityPayload,
  eventPayload,
  expectError,
  expectStatus,
  imageRef,
  insertSingleton,
  type JsonObject,
  type KindParam,
  loginActor,
  mediaFile,
  priestPayload,
  publicGet,
  publishEntry,
  publishSingletons,
  readArray,
  saveDraftOk,
  servicePayload,
  templePayload,
  trashMedia,
  uniqueSlug,
  versionOf,
} from './support'

// C09：發布前檢查與後台內容操作的補充情況（覆蓋率報告列出、既有測試沒有走到的分支）。
// 包含主祀神明與封存引用、處理失敗的圖片、替代文字帶入、沒有變更的儲存、發布排序的檢查與圖片引用、
// 複製、預覽、後台列表篩選、公開首頁精選順序

describe('C09：發布規則與後台內容操作的邊界情況', () => {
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

  async function issuesOf(kind: KindParam, id: string): Promise<unknown> {
    const check = await supervisor.content.publishCheck(kind, id)
    expectStatus(check, 200)
    return readPath(check.body, 'data', 'issues')
  }

  async function publishedPayload(id: string): Promise<unknown> {
    const row = await t.prisma.contentEntry.findUniqueOrThrow({
      where: { id },
      select: { publishedRevision: { select: { payload: true } } },
    })
    return row.publishedRevision?.payload ?? null
  }

  async function listIds(kind: KindParam, query: Record<string, string>): Promise<string[]> {
    const response = await supervisor.content.list(kind, query)
    expectStatus(response, 200)
    return readArray(response.body, 'data').map((item) => readString(item, 'id'))
  }

  it('宮廟主祀必須是已發布、分類為主祀的神明：陪祀不能發布；只改神明草稿不算；神明以主祀發布後才可發布並公開', async () => {
    const site = await publishSingletons(t, supervisor.content)
    const deity = await createPublished(supervisor.content, 'deity', deityPayload({ name: '清水祖師', category: 'COMPANION' }), uniqueSlug('deity'))
    const templeVersion = await saveDraftOk(supervisor.content, 'temple', site.temple.id, {
      expectedVersion: site.temple.version,
      payload: templePayload({ mainDeityId: deity.id }),
    })

    expect(await issuesOf('temple', site.temple.id)).toEqual([
      { path: 'mainDeityId', category: 'REFERENCE', message: '主祀必須是已發布、分類為主祀的神明' },
    ])
    expectError(await supervisor.content.publish('temple', site.temple.id, templeVersion), 422, 'PUBLISH_BLOCKED')

    // 神明草稿改為主祀但尚未發布：仍以神明的公開版本判斷
    const deityDraft = await saveDraftOk(supervisor.content, 'deity', deity.id, {
      expectedVersion: deity.version,
      payload: deityPayload({ name: '清水祖師', category: 'MAIN' }),
    })
    expect(readPath((await supervisor.content.publishCheck('temple', site.temple.id)).body, 'data', 'ok')).toBe(false)

    await publishEntry(supervisor.content, 'deity', deity.id, deityDraft)
    expect(await issuesOf('temple', site.temple.id)).toEqual([])
    await publishEntry(supervisor.content, 'temple', site.temple.id, templeVersion)
    const publicSite = await publicGet(t, 'site')
    expectStatus(publicSite, 200)
    expect(readPath(publicSite.body, 'data', 'temple', 'mainDeity', 'name')).toBe('清水祖師')
  })

  it('草稿引用的神明之後被封存：發布前檢查指出「已封存」，宮廟公開版本不變', async () => {
    const site = await publishSingletons(t, supervisor.content)
    const deity = await createPublished(supervisor.content, 'deity', deityPayload({ name: '玄天上帝', category: 'MAIN' }), uniqueSlug('deity'))
    const templeVersion = await saveDraftOk(supervisor.content, 'temple', site.temple.id, {
      expectedVersion: site.temple.version,
      payload: templePayload({ mainDeityId: deity.id }),
    })
    // 宮廟的公開版本沒有引用這位神明，所以可以封存
    expectStatus(await supervisor.content.archive('deity', deity.id, { expectedVersion: deity.version, reason: '測試封存' }), 200)

    expect(await issuesOf('temple', site.temple.id)).toEqual([{ path: 'mainDeityId', category: 'REFERENCE', message: '引用的神明已封存' }])
    expectError(await supervisor.content.publish('temple', site.temple.id, templeVersion), 422, 'PUBLISH_BLOCKED')
    const temple = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: site.temple.id }, select: { publishedRevisionId: true } })
    expect(temple.publishedRevisionId).toBe(site.temple.revisionId)
  })

  it('引用處理失敗的圖片：草稿可以存，但不能發布；圖片若已在回收區（防禦性檢查）同樣擋下', async () => {
    const mediaId = await createMedia(t, { status: 'FAILED' })
    const created = await createEntry(supervisor.content, 'service', servicePayload({ image: imageRef(mediaId) }), uniqueSlug('svc'))

    const failedIssue = '圖片處理失敗，請重試處理或重新選擇'
    expect(await issuesOf('service', created.id)).toEqual([{ path: 'image', category: 'MEDIA', message: failedIssue }])
    const blocked = await supervisor.content.publish('service', created.id, created.version)
    expectError(blocked, 422, 'PUBLISH_BLOCKED')
    expect(readPath(blocked.body, 'error', 'fieldErrors', 'payload', 'image')).toEqual([failedIssue])

    await t.prisma.mediaAsset.update({ where: { id: mediaId }, data: { status: 'READY', trashedAt: new Date() } })
    expect(await issuesOf('service', created.id)).toEqual([{ path: 'image', category: 'MEDIA', message: '圖片已移到回收區，請重新選擇' }])
    expect(await publishedPayload(created.id)).toBeNull()
  })

  it('發布時空白的圖片替代文字會帶入媒體的預設替代文字（封面與長文內圖片）；媒體沒有預設值或已填寫時不改', async () => {
    const withDefault = await createMedia(t)
    const withoutDefault = await createMedia(t)
    await t.prisma.mediaAsset.update({ where: { id: withoutDefault }, data: { defaultAlt: '' } })
    const description: JsonObject = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '活動說明' }] },
        { type: 'mediaImage', attrs: { mediaId: withDefault, alt: '' } },
        { type: 'mediaImage', attrs: { mediaId: withoutDefault, alt: '' } },
        { type: 'mediaImage', attrs: { mediaId: withDefault, alt: '自訂說明' } },
      ],
    }
    const created = await createEntry(
      supervisor.content,
      'event',
      eventPayload({ cover: imageRef(withDefault, ''), description }),
      uniqueSlug('event'),
    )
    const published = await publishEntry(supervisor.content, 'event', created.id, created.version)

    const payload = await publishedPayload(created.id)
    expect(readPath(payload, 'cover', 'alt')).toBe('預設替代文字')
    expect(readPath(payload, 'description', 'content', '1', 'attrs', 'alt')).toBe('預設替代文字')
    expect(readPath(payload, 'description', 'content', '2', 'attrs', 'alt')).toBe('')
    expect(readPath(payload, 'description', 'content', '3', 'attrs', 'alt')).toBe('自訂說明')
    // 草稿同步為發布後的內容，所以沒有「未發布的變更」
    const detail = await supervisor.content.detail('event', created.id)
    expect(readPath(detail.body, 'data', 'draft', 'cover', 'alt')).toBe('預設替代文字')
    expect(readPath(detail.body, 'data', 'hasUnpublishedChanges')).toBe(false)
    expect(versionOf(detail)).toBe(published.version)
  })

  it('內容沒有變動的自動儲存不遞增版本、不寫紀錄；存檔點只在與最近版本不同時建立', async () => {
    const payload = servicePayload({ name: '收驚' })
    const created = await createEntry(supervisor.content, 'service', payload, uniqueSlug('svc'))
    const auditCount = (await contentAudits(t.prisma)).length

    const autosave = await supervisor.content.saveDraft('service', created.id, { expectedVersion: created.version, payload })
    expectStatus(autosave, 200)
    expect(versionOf(autosave)).toBe(created.version)
    expect(await contentAudits(t.prisma)).toHaveLength(auditCount)

    // 第一次存檔點：還沒有任何版本，所以建立一個；草稿版本號不變
    const first = await supervisor.content.saveDraft('service', created.id, { expectedVersion: created.version, payload, checkpoint: true })
    expectStatus(first, 200)
    expect(versionOf(first)).toBe(created.version)
    expect(await t.prisma.contentRevision.count({ where: { entryId: created.id, source: 'CHECKPOINT' } })).toBe(1)
    const afterFirst = await contentAudits(t.prisma)
    expect(afterFirst).toHaveLength(auditCount + 1)
    expect(afterFirst.at(-1)).toMatchObject({ action: 'content.checkpoint_saved', resourceId: created.id })

    // 再按一次存檔點：與最近版本相同，不建立也不寫紀錄
    const second = await supervisor.content.saveDraft('service', created.id, { expectedVersion: created.version, payload, checkpoint: true })
    expectStatus(second, 200)
    expect(versionOf(second)).toBe(created.version)
    expect(await t.prisma.contentRevision.count({ where: { entryId: created.id } })).toBe(1)
    expect(await contentAudits(t.prisma)).toHaveLength(auditCount + 1)
  })

  it('發布排序的檢查：單筆內容沒有排序、項目重複、不存在、種類不符、已封存都拒絕，且不改任何資料', async () => {
    const a = await createPublished(supervisor.content, 'service', servicePayload({ name: '服務甲', sortOrder: 1 }), uniqueSlug('svc-a'))
    const b = await createPublished(supervisor.content, 'service', servicePayload({ name: '服務乙', sortOrder: 2 }), uniqueSlug('svc-b'))
    const deity = await createEntry(supervisor.content, 'deity', deityPayload(), uniqueSlug('deity'))

    const home = await supervisor.content.publishOrder('home', [{ id: a.id, expectedVersion: a.version }])
    expectError(home, 409, 'INVALID_TRANSITION')
    expect(readString(home.body, 'error', 'message')).toBe('首頁沒有排序')

    const duplicated = await supervisor.content.publishOrder('service', [
      { id: a.id, expectedVersion: a.version },
      { id: a.id.toUpperCase(), expectedVersion: a.version },
    ])
    expectError(duplicated, 400, 'VALIDATION_ERROR')
    expect(readPath(duplicated.body, 'error', 'fieldErrors', 'items')).toEqual(['項目不可重複'])

    const missing = await supervisor.content.publishOrder('service', [
      { id: a.id, expectedVersion: a.version },
      { id: randomUUID(), expectedVersion: 1 },
    ])
    expectError(missing, 404, 'NOT_FOUND')

    const wrongKind = await supervisor.content.publishOrder('service', [
      { id: a.id, expectedVersion: a.version },
      { id: deity.id, expectedVersion: deity.version },
    ])
    expectError(wrongKind, 404, 'NOT_FOUND')
    expect(readString(wrongKind.body, 'error', 'message')).toBe('部分內容不存在或種類不符')

    const archived = await supervisor.content.archive('service', b.id, { expectedVersion: b.version, reason: '停辦' })
    expectStatus(archived, 200)
    const withArchived = await supervisor.content.publishOrder('service', [
      { id: b.id, expectedVersion: versionOf(archived) },
      { id: a.id, expectedVersion: a.version },
    ])
    expectError(withArchived, 409, 'INVALID_TRANSITION')
    expect(readString(withArchived.body, 'error', 'message')).toBe('「服務乙」已封存，不能排序')

    // 全部被拒：服務甲的草稿版本與公開版本都沒變
    expect(await supervisor.content.version('service', a.id)).toBe(a.version)
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: a.id }, select: { publishedRevisionId: true } })
    expect(row.publishedRevisionId).toBe(a.revisionId)
  })

  it('發布排序產生新的公開版本時保留圖片引用：草稿拿掉圖片後，匿名仍可看公開圖片、圖片仍不可回收', async () => {
    const mediaId = await createMedia(t, { files: true })
    const a = await createPublished(
      supervisor.content,
      'service',
      servicePayload({ name: '服務甲', sortOrder: 1, image: imageRef(mediaId) }),
      uniqueSlug('svc-a'),
    )
    const b = await createPublished(supervisor.content, 'service', servicePayload({ name: '服務乙', sortOrder: 2 }), uniqueSlug('svc-b'))
    expectStatus(await mediaFile(t.http(), mediaId), 200)

    expectStatus(
      await supervisor.content.publishOrder('service', [
        { id: b.id, expectedVersion: b.version },
        { id: a.id, expectedVersion: a.version },
      ]),
      200,
    )
    const row = await t.prisma.contentEntry.findUniqueOrThrow({
      where: { id: a.id },
      select: { publishedRevisionId: true, publishedRevision: { select: { source: true } } },
    })
    expect(row.publishedRevisionId).not.toBe(a.revisionId)
    expect(row.publishedRevision?.source).toBe('ORDER')
    expect(await t.prisma.contentMediaRef.count({ where: { mediaId, scope: 'REVISION', revisionId: row.publishedRevisionId } })).toBe(1)

    // 草稿拿掉圖片：只剩排序產生的公開版本引用它
    await saveDraftOk(supervisor.content, 'service', a.id, {
      expectedVersion: await supervisor.content.version('service', a.id),
      payload: servicePayload({ name: '服務甲', sortOrder: 20, image: null }),
    })
    expectStatus(await mediaFile(t.http(), mediaId), 200)
    expectError(await trashMedia(supervisor.agent, mediaId), 409, 'MEDIA_IN_USE')
    const services = await publicGet(t, 'services')
    expectStatus(services, 200)
    expect(readArray(services.body, 'data').map((item) => readString(item, 'id'))).toEqual([b.id, a.id])
  })

  it('複製服務、神明、道長：名稱加「（複本）」且不超過長度上限，網址代稱加 -copy 並自動避開重複；單筆內容不可複製', async () => {
    const slug = uniqueSlug('svc')
    const service = await createEntry(supervisor.content, 'service', servicePayload({ name: '長'.repeat(40) }), slug)
    const first = await supervisor.content.duplicate('service', service.id)
    expectStatus(first, 201)
    expect(readPath(first.body, 'data', 'slug')).toBe(`${slug}-copy`)
    expect(readPath(first.body, 'data', 'draft', 'name')).toBe(`${'長'.repeat(36)}（複本）`)
    const second = await supervisor.content.duplicate('service', service.id)
    expectStatus(second, 201)
    expect(readPath(second.body, 'data', 'slug')).toBe(`${slug}-copy-2`)
    // 複製的服務有自己的預約設定，預設不開放
    const copiedBooking = await bookingServiceOf(t.prisma, readString(first.body, 'data', 'id'))
    expect(copiedBooking.bookingEnabled).toBe(false)
    expect(copiedBooking.id).not.toBe((await bookingServiceOf(t.prisma, service.id)).id)

    const deity = await createEntry(supervisor.content, 'deity', deityPayload({ name: '清水祖師' }), uniqueSlug('deity'))
    const deityCopy = await supervisor.content.duplicate('deity', deity.id)
    expectStatus(deityCopy, 201)
    expect(readPath(deityCopy.body, 'data', 'draft', 'name')).toBe('清水祖師（複本）')
    const priest = await createEntry(supervisor.content, 'priest', priestPayload({ name: '陳聖禾' }), uniqueSlug('priest'))
    const priestCopy = await supervisor.content.duplicate('priest', priest.id)
    expectStatus(priestCopy, 201)
    expect(readPath(priestCopy.body, 'data', 'draft', 'name')).toBe('陳聖禾（複本）')

    const home = await supervisor.content.duplicate('home', 'singleton')
    expectError(home, 409, 'INVALID_TRANSITION')
    expect(readString(home.body, 'error', 'message')).toBe('首頁是固定的單筆內容，不可複製')
  })

  it('預覽服務、神明、道長的草稿：以公開頁格式呈現；版本 id 格式錯誤或屬於其他內容回 404', async () => {
    const service = await createEntry(supervisor.content, 'service', servicePayload({ name: '收驚', duration: '' }), uniqueSlug('svc'))
    const servicePreview = await supervisor.content.preview('service', service.id)
    expectStatus(servicePreview, 200)
    expect(readPath(servicePreview.body, 'data', 'service')).toMatchObject({
      id: service.id,
      name: '收驚',
      duration: null,
      booking: { serviceId: (await bookingServiceOf(t.prisma, service.id)).id, enabled: false },
    })
    expect(readPath(servicePreview.body, 'data', 'deity')).toBeNull()

    const deity = await createEntry(supervisor.content, 'deity', deityPayload({ name: '玄天上帝', category: 'MAIN' }), uniqueSlug('deity'))
    const deityPreview = await supervisor.content.preview('deity', deity.id)
    expectStatus(deityPreview, 200)
    expect(readPath(deityPreview.body, 'data', 'deity')).toMatchObject({ name: '玄天上帝', category: 'MAIN' })

    const priest = await createPublished(supervisor.content, 'priest', priestPayload({ name: '林道長' }), uniqueSlug('priest'))
    const priestPreview = await supervisor.content.preview('priest', priest.id)
    expectStatus(priestPreview, 200)
    expect(readPath(priestPreview.body, 'data', 'priest', 'name')).toBe('林道長')
    // 指定版本預覽：回傳該版本 id
    const byRevision = await supervisor.content.preview('priest', priest.id, priest.revisionId)
    expectStatus(byRevision, 200)
    expect(readPath(byRevision.body, 'data', 'revisionId')).toBe(priest.revisionId)

    expectError(await supervisor.content.preview('priest', priest.id, 'not-a-uuid'), 404, 'NOT_FOUND')
    // 別筆內容的版本
    expectError(await supervisor.content.preview('deity', deity.id, priest.revisionId), 404, 'NOT_FOUND')
  })

  it('後台列表篩選與排序：關鍵字（% 與 _ 當一般字元）、公開狀態、未發布變更、封存、名稱與更新時間排序', async () => {
    const published = await createPublished(supervisor.content, 'service', servicePayload({ name: 'B 補運祭改', sortOrder: 1 }), 'list-published')
    const changed = await createPublished(supervisor.content, 'service', servicePayload({ name: 'A 收驚', sortOrder: 2 }), 'list-changed')
    await saveDraftOk(supervisor.content, 'service', changed.id, {
      expectedVersion: changed.version,
      payload: servicePayload({ name: 'A 收驚 100%', sortOrder: 2 }),
    })
    const draft = await createEntry(supervisor.content, 'service', servicePayload({ name: 'C 安太歲', sortOrder: 3 }), 'list-draft')
    const archivedEntry = await createEntry(supervisor.content, 'service', servicePayload({ name: 'D 點光明燈', sortOrder: 4 }), 'list-archived')
    expectStatus(await supervisor.content.archive('service', archivedEntry.id, { expectedVersion: archivedEntry.version, reason: '停辦' }), 200)

    // 預設依順序、不含封存
    expect(await listIds('service', {})).toEqual([published.id, changed.id, draft.id])
    expect(await listIds('service', { q: '收驚' })).toEqual([changed.id])
    expect(await listIds('service', { q: '%' })).toEqual([changed.id])
    expect(await listIds('service', { q: '_' })).toEqual([])
    // 也比對網址代稱
    expect(await listIds('service', { q: 'list-draft' })).toEqual([draft.id])
    expect(await listIds('service', { status: 'PUBLISHED' })).toEqual([published.id, changed.id])
    expect(await listIds('service', { status: 'UNPUBLISHED' })).toEqual([draft.id])
    // 從未發布也算有未發布的變更
    expect(await listIds('service', { hasUnpublishedChanges: 'true' })).toEqual([changed.id, draft.id])
    expect(await listIds('service', { hasUnpublishedChanges: 'false' })).toEqual([published.id])
    expect(await listIds('service', { archived: 'true' })).toEqual([archivedEntry.id])
    expect(await listIds('service', { sort: 'title' })).toEqual([changed.id, published.id, draft.id])
    expect(await listIds('service', { sort: 'title', order: 'desc' })).toEqual([draft.id, published.id, changed.id])
    // 更新時間預設新到舊
    expect(await listIds('service', { sort: 'updatedAt' })).toEqual([draft.id, changed.id, published.id])
  })

  it('後台列表的神明分類與活動日期篩選', async () => {
    const main = await createEntry(supervisor.content, 'deity', deityPayload({ name: '主神', category: 'MAIN' }), uniqueSlug('deity'))
    const companion = await createEntry(supervisor.content, 'deity', deityPayload({ name: '陪神', category: 'COMPANION' }), uniqueSlug('deity'))
    expect(await listIds('deity', { category: 'MAIN' })).toEqual([main.id])
    expect(await listIds('deity', { category: 'COMPANION' })).toEqual([companion.id])

    const today = taipeiToday()
    const early = await createEntry(supervisor.content, 'event', eventPayload({ date: addDays(today, 5) }), uniqueSlug('event'))
    const middle = await createEntry(supervisor.content, 'event', eventPayload({ date: addDays(today, 10) }), uniqueSlug('event'))
    const late = await createEntry(supervisor.content, 'event', eventPayload({ date: addDays(today, 20) }), uniqueSlug('event'))
    // 活動預設依日期新到舊；起訖日都包含當天
    expect(await listIds('event', { dateFrom: addDays(today, 10) })).toEqual([late.id, middle.id])
    expect(await listIds('event', { dateTo: addDays(today, 10) })).toEqual([middle.id, early.id])
    expect(await listIds('event', { dateFrom: addDays(today, 6), dateTo: addDays(today, 19) })).toEqual([middle.id])
  })

  it('公開網站：單筆內容尚未發布時回 404；首頁精選服務依首頁設定的順序，而不是服務本身的順序', async () => {
    expectError(await publicGet(t, 'site'), 404, 'NOT_FOUND')

    const a = await createPublished(supervisor.content, 'service', servicePayload({ name: '服務甲', sortOrder: 1 }), uniqueSlug('svc-a'))
    await createPublished(supervisor.content, 'service', servicePayload({ name: '服務乙', sortOrder: 2 }), uniqueSlug('svc-b'))
    const c = await createPublished(supervisor.content, 'service', servicePayload({ name: '服務丙', sortOrder: 3 }), uniqueSlug('svc-c'))
    await publishSingletons(t, supervisor.content, { home: { featuredServiceIds: [c.id, a.id] } })

    const site = await publicGet(t, 'site')
    expectStatus(site, 200)
    expect(readArray(site.body, 'data', 'home', 'featuredServices').map((item) => readString(item, 'id'))).toEqual([c.id, a.id])
  })

  it('新增時 payload.kind 與路徑不符回欄位錯誤；singleton 代稱只適用單筆內容；版本 id 錯誤或不存在回 404', async () => {
    const mismatch = await supervisor.content.create('service', { payload: { kind: 'EVENT' } })
    expectError(mismatch, 400, 'VALIDATION_ERROR')
    expect(readPath(mismatch.body, 'error', 'fieldErrors', 'payload', 'kind')).toEqual(['內容種類必須是 SERVICE'])
    expect(await t.prisma.contentEntry.count()).toBe(0)

    const uninitialized = await supervisor.content.detail('temple', 'singleton')
    expectError(uninitialized, 404, 'NOT_FOUND')
    expect(readString(uninitialized.body, 'error', 'message')).toBe('此內容尚未初始化，請先執行 npm run db:seed')
    const templeId = await insertSingleton(t.prisma, 'TEMPLE', templePayload())
    const temple = await supervisor.content.detail('temple', 'singleton')
    expectStatus(temple, 200)
    expect(readPath(temple.body, 'data', 'id')).toBe(templeId)
    expectError(await supervisor.content.detail('service', 'singleton'), 404, 'NOT_FOUND')

    const entry = await createPublished(supervisor.content, 'service', servicePayload(), uniqueSlug('svc'))
    expectStatus(await supervisor.content.revision('service', entry.id, entry.revisionId), 200)
    expectError(await supervisor.content.revision('service', entry.id, 'not-a-uuid'), 404, 'NOT_FOUND')
    expectError(await supervisor.content.revision('service', entry.id, randomUUID()), 404, 'NOT_FOUND')
  })
})
