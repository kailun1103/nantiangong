import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Prisma } from '../../src/generated/prisma/client'
import { runInTransaction } from '../../src/database/transactions'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'
import { addMediaRef, createContentFixture, makeJpeg, uploadImage } from './media-fixtures'

describe('媒體引用、回收與永久刪除（M04）', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
  })
  afterAll(async () => {
    await t.close()
  })
  beforeEach(() => resetDatabase(t.prisma))

  async function setup() {
    const supervisor = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const admin = await createAdminUser(t.prisma, { role: 'ADMIN' })
    const sup = await loginAs(t, supervisor)
    const adm = await loginAs(t, admin)
    return { sup: sup.agent, adm: adm.agent }
  }

  function mediaFileKeys(id: string): Promise<string[]> {
    return Promise.all([
      t.prisma.mediaAsset.findUniqueOrThrow({ where: { id }, select: { storageKey: true } }),
      t.prisma.mediaVariant.findMany({ where: { mediaId: id }, select: { storageKey: true } }),
    ]).then(([asset, variants]) => [asset.storageKey, ...variants.map((v) => v.storageKey)])
  }

  function fileExists(key: string): boolean {
    return existsSync(join(t.config.storage.mediaRoot, ...key.split('/')))
  }

  it('草稿或歷史版本引用時，回收與永久刪除都回 409 MEDIA_IN_USE', async () => {
    const { sup } = await setup()
    const draftOnly = await uploadImage(sup, await makeJpeg(200, 100, { seed: 1 }), 'draft.jpg')
    const historical = await uploadImage(sup, await makeJpeg(200, 100, { seed: 2 }), 'old.jpg')
    const content = await createContentFixture(t.prisma, { title: '中元普渡' })
    await addMediaRef(t.prisma, content, draftOnly, 'DRAFT')
    // 歷史版本（非目前公開）引用
    await addMediaRef(t.prisma, content, historical, 'REVISION')

    for (const id of [draftOnly, historical]) {
      const response = await sup.post(`/api/v1/admin/media/${id}/trash`)
      expect(response.status).toBe(409)
      expect(errorCode(response.body)).toBe('MEDIA_IN_USE')
    }

    // 已在回收桶的媒體後來被引用（例如資料直接寫入），永久刪除仍會在鎖內檢查
    await t.prisma.mediaAsset.update({ where: { id: draftOnly }, data: { trashedAt: new Date() } })
    const purge = await sup.delete(`/api/v1/admin/media/${draftOnly}`)
    expect(purge.status).toBe(409)
    expect(errorCode(purge.body)).toBe('MEDIA_IN_USE')
    expect(await t.prisma.mediaAsset.count()).toBe(2)
    const rejected = await t.prisma.auditLog.findFirst({ where: { resourceId: draftOnly, action: 'media.purge_rejected' } })
    expect(readPath(rejected?.changes, 'reason', 'to')).toBe('MEDIA_IN_USE')

    const usages = await sup.get(`/api/v1/admin/media/${historical}/usages`).expect(200)
    expect(readPath(usages.body, 'data', '0')).toMatchObject({
      entryTitle: '中元普渡',
      kind: 'EVENT',
      kindLabel: '活動',
      fieldPath: 'cover.image',
      scope: 'REVISION',
      revisionNo: 1,
      isPublished: false,
      editPath: `/admin/content/events/${content.entryId}`,
    })
    const detail = await sup.get(`/api/v1/admin/media/${historical}`).expect(200)
    expect(readPath(detail.body, 'data', 'usageCount')).toBe(1)
    // draftOnly 已在回收桶，預設列表只剩 historical
    const inUse = await sup.get('/api/v1/admin/media').query({ usage: 'IN_USE' }).expect(200)
    expect(readPath(inUse.body, 'meta', 'total')).toBe(1)
    const unused = await sup.get('/api/v1/admin/media').query({ usage: 'UNUSED' }).expect(200)
    expect(readPath(unused.body, 'meta', 'total')).toBe(0)
  })

  it('一般管理員不可回收、還原、永久刪除；主管可回收→還原→回收→永久刪除，只刪除該媒體的檔案', async () => {
    const { sup, adm } = await setup()
    const target = await uploadImage(adm, await makeJpeg(300, 200, { seed: 3 }), 'target.jpg')
    const other = await uploadImage(adm, await makeJpeg(300, 200, { seed: 4 }), 'other.jpg')
    const targetKeys = await mediaFileKeys(target)
    const otherKeys = await mediaFileKeys(other)

    for (const request of [adm.post(`/api/v1/admin/media/${target}/trash`), adm.post(`/api/v1/admin/media/${target}/restore`), adm.delete(`/api/v1/admin/media/${target}`)]) {
      const response = await request
      expect(response.status).toBe(403)
      expect(errorCode(response.body)).toBe('FORBIDDEN')
    }

    // 未在回收桶不可永久刪除
    const notTrashed = await sup.delete(`/api/v1/admin/media/${target}`)
    expect(notTrashed.status).toBe(409)
    expect(errorCode(notTrashed.body)).toBe('INVALID_TRANSITION')

    const trashed = await sup.post(`/api/v1/admin/media/${target}/trash`).expect(200)
    expect(readPath(trashed.body, 'data', 'trashedAt')).toEqual(expect.any(String))
    const list = await sup.get('/api/v1/admin/media').expect(200)
    expect(readPath(list.body, 'meta', 'total')).toBe(1)
    const bin = await sup.get('/api/v1/admin/media').query({ trashed: 'true' }).expect(200)
    expect(readPath(bin.body, 'data', '0', 'id')).toBe(target)

    const restored = await sup.post(`/api/v1/admin/media/${target}/restore`).expect(200)
    expect(readPath(restored.body, 'data', 'trashedAt')).toBeNull()

    await sup.post(`/api/v1/admin/media/${target}/trash`).expect(200)
    await sup.delete(`/api/v1/admin/media/${target}`).expect(204)
    expect(await t.prisma.mediaAsset.findUnique({ where: { id: target } })).toBeNull()
    expect(await t.prisma.mediaVariant.count({ where: { mediaId: target } })).toBe(0)
    for (const key of targetKeys) expect(fileExists(key)).toBe(false)
    for (const key of otherKeys) expect(fileExists(key)).toBe(true)

    const actions = await t.prisma.auditLog.findMany({ where: { resourceId: target }, orderBy: { createdAt: 'asc' }, select: { action: true } })
    expect(actions.map((a) => a.action)).toEqual([
      'media.uploaded',
      'media.purge_rejected',
      'media.trashed',
      'media.restored',
      'media.trashed',
      'media.purged',
    ])

    // 再次刪除（重試）回 404，不影響其他檔案
    await sup.delete(`/api/v1/admin/media/${target}`).expect(404)
    for (const key of otherKeys) expect(fileExists(key)).toBe(true)
  })

  it('同時新增引用與回收：內容端持有 FOR SHARE 並新增引用時，回收等待後回 409，引用保持完整', async () => {
    const { sup } = await setup()
    const id = await uploadImage(sup, await makeJpeg(200, 200, { seed: 5 }), 'race.jpg')
    const content = await createContentFixture(t.prisma)

    let releaseContent: () => void = () => undefined
    const contentMayCommit = new Promise<void>((resolve) => {
      releaseContent = resolve
    })
    let markLocked: () => void = () => undefined
    const contentLocked = new Promise<void>((resolve) => {
      markLocked = resolve
    })

    // 模擬內容存草稿：依 id 排序對引用的媒體 FOR SHARE，在同一交易內新增引用
    const contentSave = runInTransaction(
      t.prisma,
      async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>(
          Prisma.sql`SELECT "id"::text AS "id" FROM "media_assets" WHERE "id" = ANY(${[id]}::uuid[]) AND "status" = 'READY' AND "trashed_at" IS NULL ORDER BY "id" FOR SHARE`,
        )
        expect(locked).toHaveLength(1)
        await tx.contentMediaRef.create({ data: { entryId: content.entryId, scope: 'DRAFT', fieldPath: 'cover.image', mediaId: id } })
        markLocked()
        await contentMayCommit
      },
      { timeoutMs: 20_000 },
    )

    await contentLocked
    const trashRequest = sup.post(`/api/v1/admin/media/${id}/trash`).then((response) => response)
    // 回收請求必須等待內容交易釋放鎖
    await delay(300)
    releaseContent()
    await contentSave
    const trash = await trashRequest
    expect(trash.status).toBe(409)
    expect(errorCode(trash.body)).toBe('MEDIA_IN_USE')

    const asset = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id } })
    expect(asset.trashedAt).toBeNull()
    expect(await t.prisma.contentMediaRef.count({ where: { mediaId: id } })).toBe(1)
  })

  it('同時新增引用與永久刪除：刪除持有鎖時，內容端的 FOR SHARE 等待後找不到媒體，不會建立失效引用', async () => {
    const { sup } = await setup()
    const id = await uploadImage(sup, await makeJpeg(200, 200, { seed: 6 }), 'purge-race.jpg')
    await sup.post(`/api/v1/admin/media/${id}/trash`).expect(200)
    const content = await createContentFixture(t.prisma)

    const purge = sup.delete(`/api/v1/admin/media/${id}`).then((response) => response)
    const contentSave = (async () => {
      await delay(20)
      return runInTransaction(t.prisma, async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>(
          Prisma.sql`SELECT "id"::text AS "id" FROM "media_assets" WHERE "id" = ANY(${[id]}::uuid[]) AND "trashed_at" IS NULL ORDER BY "id" FOR SHARE`,
        )
        if (locked.length === 0) return 'rejected' as const
        await tx.contentMediaRef.create({ data: { entryId: content.entryId, scope: 'DRAFT', fieldPath: 'cover.image', mediaId: id } })
        return 'saved' as const
      })
    })()

    const [purgeResponse, saveResult] = await Promise.all([purge, contentSave])
    // 媒體已在回收桶，內容端一律拒絕；永久刪除成功且沒有留下指向不存在媒體的引用
    expect(saveResult).toBe('rejected')
    expect(purgeResponse.status).toBe(204)
    expect(await t.prisma.contentMediaRef.count()).toBe(0)
  })

  it('備份持有維護鎖時永久刪除回 409 MAINTENANCE_LOCKED 並留紀錄', async () => {
    const { sup } = await setup()
    const id = await uploadImage(sup, await makeJpeg(120, 120, { seed: 7 }), 'locked.jpg')
    await sup.post(`/api/v1/admin/media/${id}/trash`).expect(200)

    const backup = new Client({ connectionString: t.config.database.url })
    await backup.connect()
    try {
      await backup.query('SELECT pg_advisory_lock(72002001)')
      const response = await sup.delete(`/api/v1/admin/media/${id}`)
      expect(response.status).toBe(409)
      expect(errorCode(response.body)).toBe('MAINTENANCE_LOCKED')
      expect(await t.prisma.mediaAsset.count({ where: { id } })).toBe(1)
      const audit = await t.prisma.auditLog.findFirst({ where: { resourceId: id, action: 'media.purge_rejected' } })
      expect(readPath(audit?.changes, 'reason', 'to')).toBe('MAINTENANCE_LOCKED')
    } finally {
      await backup.query('SELECT pg_advisory_unlock(72002001)')
      await backup.end()
    }
    await sup.delete(`/api/v1/admin/media/${id}`).expect(204)
  })
})
