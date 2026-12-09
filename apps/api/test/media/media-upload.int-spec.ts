import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Injectable } from '@nestjs/common'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MediaProcessingError, MediaProcessorService, type GeneratedVariant } from '../../src/modules/media/processing/media-processor.service'
import { createAdminUser, createTestApp, errorCode, loginAs, readPath, readString, resetDatabase, type TestApp } from '../helpers'
import { makeJpeg, makePng, makeWebp, uploadImage } from './media-fixtures'

// 第一次產生衍生圖時故意失敗，用來驗證 FAILED 與重試
@Injectable()
class FlakyProcessor extends MediaProcessorService {
  failNext = true

  override async generateVariants(originalPath: string): Promise<GeneratedVariant[]> {
    if (this.failNext) {
      this.failNext = false
      throw new MediaProcessingError('模擬的處理失敗')
    }
    return super.generateVariants(originalPath)
  }
}

function stagingFiles(t: TestApp): string[] {
  const dir = join(t.config.storage.mediaRoot, 'staging')
  return existsSync(dir) ? readdirSync(dir) : []
}

describe('媒體上傳與處理（M02）', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
  })
  afterAll(async () => {
    await t.close()
  })
  beforeEach(() => resetDatabase(t.prisma))

  it('上傳 JPEG：轉正、產生四種 WebP 衍生圖且不放大、記錄實際尺寸', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    // 寬 1200、高 600，EXIF 方向 6：轉正後應為 600×1200
    const response = await agent.post('/api/v1/admin/media').attach('file', await makeJpeg(1200, 600, { orientation: 6 }), '廟埕.jpg')
    expect(response.status).toBe(201)
    expect(readPath(response.body, 'data', 'duplicate')).toBe(false)
    const media = readPath(response.body, 'data', 'media')
    expect(readPath(media, 'status')).toBe('READY')
    expect(readPath(media, 'originalFilename')).toBe('廟埕.jpg')
    expect(readPath(media, 'title')).toBe('廟埕.jpg')
    expect(readPath(media, 'mime')).toBe('image/jpeg')
    expect(readPath(media, 'width')).toBe(600)
    expect(readPath(media, 'height')).toBe(1200)
    expect(readPath(media, 'source')).toBe('UPLOAD')

    const id = readString(media, 'id')
    const variants = await t.prisma.mediaVariant.findMany({ where: { mediaId: id }, orderBy: { width: 'asc' } })
    expect(variants.map((v) => v.variant).sort()).toEqual(['w1600', 'w2400', 'w400', 'w960'])
    const byName = new Map(variants.map((v) => [v.variant, v]))
    expect(byName.get('w400')).toMatchObject({ width: 200, height: 400, mime: 'image/webp' })
    expect(byName.get('w960')).toMatchObject({ width: 480, height: 960 })
    // 原圖長邊 1200，不放大
    expect(byName.get('w1600')).toMatchObject({ width: 600, height: 1200 })
    expect(byName.get('w2400')).toMatchObject({ width: 600, height: 1200 })

    const asset = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id } })
    expect(asset.storageKey).toMatch(/^originals\/[0-9a-f]{2}\/[0-9a-f-]{36}\.jpg$/)
    expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/)
    for (const key of [asset.storageKey, ...variants.map((v) => v.storageKey)]) {
      expect(key.startsWith('originals/') || key.startsWith('variants/')).toBe(true)
      expect(existsSync(join(t.config.storage.mediaRoot, ...key.split('/')))).toBe(true)
    }
    expect(stagingFiles(t)).toEqual([])

    const audit = await t.prisma.auditLog.findFirst({ where: { resourceType: 'media_asset', resourceId: id } })
    expect(audit?.action).toBe('media.uploaded')

    // 後台可取衍生圖；只回衍生圖，不給原檔
    const image = await agent.get(`/media/${id}/w400`).expect(200)
    expect(image.headers['content-type']).toBe('image/webp')
  })

  it('PNG 與 WebP 也可上傳；相同檔案再次上傳回既有媒體，不重複建立', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const png = await makePng(300, 200)
    const firstId = await uploadImage(agent, png, 'a.png')
    await uploadImage(agent, await makeWebp(320, 240), 'b.webp')

    const again = await agent.post('/api/v1/admin/media').attach('file', png, '同一張改名.png').expect(200)
    expect(readPath(again.body, 'data', 'duplicate')).toBe(true)
    expect(readString(again.body, 'data', 'media', 'id')).toBe(firstId)
    expect(readString(again.body, 'data', 'message')).toContain('已在媒體庫中')
    expect(await t.prisma.mediaAsset.count()).toBe(2)
    expect(stagingFiles(t)).toEqual([])
  })

  it('偽裝格式、損壞圖、不支援格式皆拒絕，且不留下資料與暫存檔', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))

    const fake = await agent.post('/api/v1/admin/media').attach('file', Buffer.from('這不是圖片，只是改了副檔名'), 'fake.jpg')
    expect(fake.status).toBe(415)
    expect(errorCode(fake.body)).toBe('UNSUPPORTED_MEDIA_TYPE')

    const gif = await agent
      .post('/api/v1/admin/media')
      .attach('file', Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), 'x.png')
    expect(gif.status).toBe(415)

    // 截斷的 JPEG：檔頭完整但影像資料不完整
    const full = await makeJpeg(800, 600, { seed: 3 })
    const truncated = full.subarray(0, Math.floor(full.length * 0.6))
    const broken = await agent.post('/api/v1/admin/media').attach('file', truncated, 'broken.jpg')
    expect(broken.status).toBe(400)
    expect(errorCode(broken.body)).toBe('VALIDATION_ERROR')

    const missing = await agent.post('/api/v1/admin/media').field('category', '活動')
    expect(missing.status).toBe(400)

    expect(await t.prisma.mediaAsset.count()).toBe(0)
    expect(stagingFiles(t)).toEqual([])
  })

  it('未登入不可上傳', async () => {
    const response = await t.http().post('/api/v1/admin/media').set('Origin', t.config.http.appOrigin).attach('file', await makePng(10, 10), 'a.png')
    expect(response.status).toBe(401)
  })

  it('metadata 編輯使用 expectedVersion，互蓋回 409；焦點超出範圍回 400', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const id = await uploadImage(agent, await makeJpeg(400, 300), 'meta.jpg')

    const updated = await agent
      .patch(`/api/v1/admin/media/${id}`)
      .send({ expectedVersion: 1, title: '正殿', category: '宮廟', tags: ['正殿', ' 夜景 ', '正殿'], defaultAlt: '正殿外觀', focalX: 0.3, focalY: 0.7 })
      .expect(200)
    expect(readPath(updated.body, 'data', 'version')).toBe(2)
    expect(readPath(updated.body, 'data', 'tags')).toEqual(['正殿', '夜景'])
    expect(readPath(updated.body, 'data', 'focalX')).toBe(0.3)

    const conflict = await agent.patch(`/api/v1/admin/media/${id}`).send({ expectedVersion: 1, title: '舊畫面' })
    expect(conflict.status).toBe(409)
    expect(errorCode(conflict.body)).toBe('EDIT_CONFLICT')

    const invalid = await agent.patch(`/api/v1/admin/media/${id}`).send({ expectedVersion: 2, focalX: 1.5 })
    expect(invalid.status).toBe(400)
    expect(errorCode(invalid.body)).toBe('VALIDATION_ERROR')

    // 預設替代文字上限與內容圖片替代文字相同（200 字），選圖帶入後內容仍可存檔
    const longAlt = await agent.patch(`/api/v1/admin/media/${id}`).send({ expectedVersion: 2, defaultAlt: '字'.repeat(201) })
    expect(longAlt.status).toBe(400)
    expect(readPath(longAlt.body, 'error', 'fieldErrors', 'defaultAlt')).toBeDefined()
    await agent.patch(`/api/v1/admin/media/${id}`).send({ expectedVersion: 2, defaultAlt: '字'.repeat(200) }).expect(200)

    const audit = await t.prisma.auditLog.findFirst({ where: { resourceId: id, action: 'media.updated' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
    expect(readPath(audit?.changes, 'title')).toEqual({ from: 'meta.jpg', to: '正殿' })

    const facets = await agent.get('/api/v1/admin/media/facets').expect(200)
    expect(readPath(facets.body, 'data', 'tags')).toEqual(['夜景', '正殿'])
  })

  it('列表可依名稱、原檔名、分類、狀態、使用狀態與回收桶篩選並分頁', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const a = await uploadImage(agent, await makeJpeg(100, 80, { seed: 1 }), 'IMG_0001.jpg')
    await uploadImage(agent, await makeJpeg(100, 80, { seed: 2 }), 'IMG_0002.jpg')
    await agent.patch(`/api/v1/admin/media/${a}`).send({ expectedVersion: 1, title: '天公爐', category: '宮廟' }).expect(200)

    const byTitle = await agent.get('/api/v1/admin/media').query({ q: '天公' }).expect(200)
    expect(readPath(byTitle.body, 'meta', 'total')).toBe(1)
    const byFilename = await agent.get('/api/v1/admin/media').query({ q: 'img_0002' }).expect(200)
    expect(readPath(byFilename.body, 'meta', 'total')).toBe(1)
    const byCategory = await agent.get('/api/v1/admin/media').query({ category: '宮廟' }).expect(200)
    expect(readPath(byCategory.body, 'data', '0', 'id')).toBe(a)
    const ready = await agent.get('/api/v1/admin/media').query({ status: 'READY', usage: 'UNUSED', pageSize: 1 }).expect(200)
    expect(readPath(ready.body, 'meta')).toEqual({ page: 1, pageSize: 1, total: 2 })
    const trashed = await agent.get('/api/v1/admin/media').query({ trashed: 'true' }).expect(200)
    expect(readPath(trashed.body, 'meta', 'total')).toBe(0)
    const bad = await agent.get('/api/v1/admin/media').query({ status: 'DONE' })
    expect(bad.status).toBe(400)
  })

  it('未選分類與匯入一致歸入「未分類」；篩選「未分類」也找得到沒有分類的舊資料；清空分類回到「未分類」', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const plain = await uploadImage(agent, await makeJpeg(90, 60, { seed: 21 }), 'plain.jpg')
    const blank = await agent.post('/api/v1/admin/media').field('category', '  ').attach('file', await makeJpeg(90, 60, { seed: 22 }), 'blank.jpg').expect(201)
    const legacy = await uploadImage(agent, await makeJpeg(90, 60, { seed: 23 }), 'legacy.jpg')
    const temple = await agent.post('/api/v1/admin/media').field('category', '宮廟').attach('file', await makeJpeg(90, 60, { seed: 24 }), 'temple.jpg').expect(201)
    const templeId = readString(temple.body, 'data', 'media', 'id')
    // 修正前上傳、分類為 null 的舊資料
    await t.prisma.mediaAsset.update({ where: { id: legacy }, data: { category: null } })

    expect(readPath((await agent.get(`/api/v1/admin/media/${plain}`).expect(200)).body, 'data', 'category')).toBe('未分類')
    expect(readPath(blank.body, 'data', 'media', 'category')).toBe('未分類')
    const uncategorized = await agent.get('/api/v1/admin/media').query({ category: '未分類', pageSize: 50 }).expect(200)
    const rows = readPath(uncategorized.body, 'data')
    const ids = Array.isArray(rows) ? rows.map((item: unknown) => readPath(item, 'id')) : []
    expect(new Set(ids)).toEqual(new Set([plain, readString(blank.body, 'data', 'media', 'id'), legacy]))

    const cleared = await agent.patch(`/api/v1/admin/media/${templeId}`).send({ expectedVersion: 1, category: '' }).expect(200)
    expect(readPath(cleared.body, 'data', 'category')).toBe('未分類')
  })

  it('媒體詳細的最後更新者：上傳者，之後是最近一次修改或回收的人', async () => {
    const uploader = await createAdminUser(t.prisma, { displayName: '上傳的管理員' })
    const editor = await createAdminUser(t.prisma, { role: 'SUPERVISOR', displayName: '修改的主管' })
    const { agent } = await loginAs(t, uploader)
    const { agent: supervisorAgent } = await loginAs(t, editor)
    const id = await uploadImage(agent, await makeJpeg(90, 60, { seed: 31 }), 'who.jpg')

    const afterUpload = await agent.get(`/api/v1/admin/media/${id}`).expect(200)
    expect(readPath(afterUpload.body, 'data', 'createdBy')).toEqual({ id: uploader.id, displayName: '上傳的管理員' })
    expect(readPath(afterUpload.body, 'data', 'updatedBy')).toEqual({ id: uploader.id, displayName: '上傳的管理員' })

    const edited = await supervisorAgent.patch(`/api/v1/admin/media/${id}`).send({ expectedVersion: 1, title: '改名' }).expect(200)
    expect(readPath(edited.body, 'data', 'createdBy')).toEqual({ id: uploader.id, displayName: '上傳的管理員' })
    expect(readPath(edited.body, 'data', 'updatedBy')).toEqual({ id: editor.id, displayName: '修改的主管' })

    // 被拒絕的永久刪除（未在回收桶）不算更新
    expect((await supervisorAgent.delete(`/api/v1/admin/media/${id}`)).status).toBe(409)
    await agent.patch(`/api/v1/admin/media/${id}`).send({ expectedVersion: 2, defaultAlt: '說明' }).expect(200)
    expect((await supervisorAgent.delete(`/api/v1/admin/media/${id}`)).status).toBe(409)
    const latest = await supervisorAgent.get(`/api/v1/admin/media/${id}`).expect(200)
    expect(readPath(latest.body, 'data', 'updatedBy')).toEqual({ id: uploader.id, displayName: '上傳的管理員' })

    const trashed = await supervisorAgent.post(`/api/v1/admin/media/${id}/trash`).expect(200)
    expect(readPath(trashed.body, 'data', 'updatedBy')).toEqual({ id: editor.id, displayName: '修改的主管' })
  })
})

describe('上傳限制（M02）', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp({ env: { MEDIA_MAX_PIXELS: '10000', MEDIA_MAX_UPLOAD_BYTES: '20000' } })
  })
  afterAll(async () => {
    await t.close()
  })
  beforeEach(() => resetDatabase(t.prisma))

  it('超過像素或檔案大小上限回 413', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const tooManyPixels = await agent.post('/api/v1/admin/media').attach('file', await makePng(200, 200), 'big.png')
    expect(tooManyPixels.status).toBe(413)
    expect(errorCode(tooManyPixels.body)).toBe('PAYLOAD_TOO_LARGE')

    const tooLarge = await agent.post('/api/v1/admin/media').attach('file', Buffer.alloc(30_000, 1), 'large.jpg')
    expect(tooLarge.status).toBe(413)
    expect(errorCode(tooLarge.body)).toBe('PAYLOAD_TOO_LARGE')
    // 收檔途中就超過上限（multer 中斷）時，訊息同樣寫出上限
    expect(readString(tooLarge.body, 'error', 'message')).toBe('檔案超過上限 19.5 KiB')

    expect(await t.prisma.mediaAsset.count()).toBe(0)
    expect(stagingFiles(t)).toEqual([])
  })
})

describe('處理失敗與重試（M02）', () => {
  let t: TestApp
  let flaky: FlakyProcessor

  beforeAll(async () => {
    t = await createTestApp({ override: (builder) => builder.overrideProvider(MediaProcessorService).useClass(FlakyProcessor) })
    const instance = t.app.get(MediaProcessorService)
    if (!(instance instanceof FlakyProcessor)) throw new Error('測試 provider 未生效')
    flaky = instance
  })
  afterAll(async () => {
    await t.close()
  })
  beforeEach(() => resetDatabase(t.prisma))

  it('處理失敗標 FAILED、沒有衍生圖也不能被取用；重試後 READY', async () => {
    flaky.failNext = true
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const response = await agent.post('/api/v1/admin/media').attach('file', await makeJpeg(500, 400), 'retry.jpg').expect(201)
    const id = readString(response.body, 'data', 'media', 'id')
    expect(readPath(response.body, 'data', 'media', 'status')).toBe('FAILED')
    expect(readPath(response.body, 'data', 'media', 'processingError')).toBe('模擬的處理失敗')
    expect(readPath(response.body, 'data', 'media', 'canRetry')).toBe(true)
    expect(readString(response.body, 'data', 'message')).toContain('處理失敗')

    expect(await t.prisma.mediaVariant.count({ where: { mediaId: id } })).toBe(0)
    await agent.get(`/media/${id}/w400`).expect(404)
    // 選圖器只列 READY
    const pickable = await agent.get('/api/v1/admin/media').query({ status: 'READY' }).expect(200)
    expect(readPath(pickable.body, 'meta', 'total')).toBe(0)

    const retried = await agent.post(`/api/v1/admin/media/${id}/retry`).expect(200)
    expect(readPath(retried.body, 'data', 'status')).toBe('READY')
    expect(readPath(retried.body, 'data', 'variants')).toHaveLength(4)
    await agent.get(`/media/${id}/w400`).expect(200)

    // READY 不可再重試
    const again = await agent.post(`/api/v1/admin/media/${id}/retry`)
    expect(again.status).toBe(409)
    expect(errorCode(again.body)).toBe('INVALID_TRANSITION')
    expect(stagingFiles(t)).toEqual([])
  })
})
