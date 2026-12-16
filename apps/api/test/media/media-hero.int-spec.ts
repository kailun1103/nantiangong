import { existsSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MediaHeroService } from '../../src/modules/media/hero/media-hero.service'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import { type Actor, expectStatus, homePayload, loginActor, publicGet, publishEntry, publishSingletons, saveDraftOk } from '../content/support'
import { makeJpeg, uploadImage } from './media-fixtures'

// 首頁主視覺高解析版：發布首頁後在背景由原檔產生 hero-* 衍生圖，經 /media/:id/:variant 提供，
// 公開首頁資料帶 wideSrcSet；換焦點後舊橫幅移除；永久刪除媒體時一併刪檔

function heroImage(mediaId: string, focalY: number) {
  return { mediaId, alt: '廟埕', focalX: 0.5, focalY }
}

describe('首頁主視覺高解析版', () => {
  let t: TestApp
  let hero: MediaHeroService
  let actor: Actor

  beforeAll(async () => {
    t = await createTestApp()
    hero = t.app.get(MediaHeroService)
  })
  afterAll(async () => {
    await t.close()
  })
  beforeEach(async () => {
    await hero.whenIdle()
    await resetDatabase(t.prisma)
    actor = await loginActor(t, 'SUPERVISOR')
  })

  const heroRows = (mediaId: string) =>
    t.prisma.mediaVariant.findMany({ where: { mediaId, variant: { startsWith: 'hero-' } }, orderBy: { variant: 'asc' } })
  const fileExists = (key: string): boolean => existsSync(join(t.config.storage.mediaRoot, ...key.split('/')))

  it('發布首頁後產生橫幅與整張高解析版；圖片端點提供 WebP，公開首頁帶 wideSrcSet；換焦點後舊橫幅移除', async () => {
    // 2600×3600 直式：一般衍生圖最寬 1733；橫幅只做 1920（不放大），整張圖做 2400
    const mediaId = await uploadImage(actor.agent, await makeJpeg(2600, 3600, { seed: 21 }), 'hero.jpg')
    const site = await publishSingletons(t, actor.content, { home: { heroImage: heroImage(mediaId, 0.38) } })
    await hero.whenIdle()

    const rows = await heroRows(mediaId)
    expect(rows.map((row) => [row.variant, row.width, row.height, row.mime])).toEqual([
      ['hero-0380-1920', 1920, 1440, 'image/webp'],
      ['hero-full-2400', 2400, Math.round((3600 * 2400) / 2600), 'image/webp'],
    ])
    for (const row of rows) {
      expect(row.storageKey).toMatch(new RegExp(`^variants/${mediaId.slice(0, 2)}/${mediaId}/${row.variant}-[0-9a-f]{12}\\.webp$`))
      expect(fileExists(row.storageKey)).toBe(true)
    }

    // 匿名可取（首頁已公開引用），與一般衍生圖相同的快取設定
    const band = await t
      .http()
      .get(`/media/${mediaId}/hero-0380-1920`)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: Buffer) => chunks.push(chunk))
        res.on('end', () => done(null, Buffer.concat(chunks)))
      })
    expect(band.status).toBe(200)
    expect(band.headers['content-type']).toBe('image/webp')
    expect(band.headers['cache-control']).toBe('public, max-age=3600')
    expect(band.headers.etag).toBe(`"${rows[0].id}"`)
    const meta = await sharp(band.body as Buffer).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 1920, 1440])
    // 不存在的焦點、格式不符的名稱一律 404
    await t.http().get(`/media/${mediaId}/hero-0500-1920`).expect(404)
    await t.http().get(`/media/${mediaId}/hero-abc-1920`).expect(404)

    const publicSite = await publicGet(t, 'site')
    expectStatus(publicSite, 200)
    const image = readPath(publicSite.body, 'data', 'home', 'heroImage')
    expect(readPath(image, 'wideSrcSet')).toEqual([{ url: `/media/${mediaId}/hero-0380-1920`, width: 1920 }])
    const normal = await t.prisma.mediaVariant.findMany({ where: { mediaId, variant: { in: ['w400', 'w960', 'w1600', 'w2400'] } }, orderBy: { width: 'asc' } })
    expect(normal.at(-1)?.width).toBe(1733)
    expect(readPath(image, 'srcSet')).toEqual([
      ...normal.map((row) => ({ url: `/media/${mediaId}/${row.variant}`, width: row.width })),
      { url: `/media/${mediaId}/hero-full-2400`, width: 2400 },
    ])

    // 後台媒體庫只列一般衍生圖
    const detail = await actor.agent.get(`/api/v1/admin/media/${mediaId}`).expect(200)
    expect((readPath(detail.body, 'data', 'variants') as Array<{ variant: string }>).map((item) => item.variant)).toEqual(['w400', 'w960', 'w1600', 'w2400'])

    // 換焦點並發布：新焦點的橫幅產生，舊橫幅資料列與檔案移除；整張圖沿用
    const oldBand = rows[0]
    const version = await saveDraftOk(actor.content, 'home', site.home.id, {
      expectedVersion: site.home.version,
      payload: homePayload({ heroImage: heroImage(mediaId, 0.6) }),
    })
    await publishEntry(actor.content, 'home', site.home.id, version)
    await hero.whenIdle()

    const after = await heroRows(mediaId)
    expect(after.map((row) => row.variant)).toEqual(['hero-0600-1920', 'hero-full-2400'])
    expect(after[1].id).toBe(rows[1].id)
    expect(fileExists(oldBand.storageKey)).toBe(false)
    await t.http().get(`/media/${mediaId}/hero-0380-1920`).expect(404)
    await t.http().get(`/media/${mediaId}/hero-0600-1920`).expect(200)
    const updated = await publicGet(t, 'site')
    expect(readPath(updated.body, 'data', 'home', 'heroImage', 'wideSrcSet')).toEqual([{ url: `/media/${mediaId}/hero-0600-1920`, width: 1920 }])
  })

  it('啟動時補產生目前公開首頁的主視覺高解析版（既有資料）', async () => {
    const mediaId = await uploadImage(actor.agent, await makeJpeg(2600, 3600, { seed: 22 }), 'existing.jpg')
    await publishSingletons(t, actor.content, { home: { heroImage: heroImage(mediaId, 0.5) } })
    await hero.whenIdle()
    // 模擬功能上線前就已發布的首頁：沒有任何高解析版
    await t.prisma.mediaVariant.deleteMany({ where: { mediaId, variant: { startsWith: 'hero-' } } })
    const before = await publicGet(t, 'site')
    expect(readPath(before.body, 'data', 'home', 'heroImage', 'wideSrcSet')).toBeUndefined()

    hero.scheduleHomeHeroSync('API 啟動')
    await hero.whenIdle()
    expect((await heroRows(mediaId)).map((row) => row.variant)).toEqual(['hero-0500-1920', 'hero-full-2400'])
    const after = await publicGet(t, 'site')
    expect(readPath(after.body, 'data', 'home', 'heroImage', 'wideSrcSet')).toEqual([{ url: `/media/${mediaId}/hero-0500-1920`, width: 1920 }])
  })

  it('沒有被引用的草稿圖：匿名取不到高解析版；永久刪除媒體時一併刪除資料列與檔案', async () => {
    const mediaId = await uploadImage(actor.agent, await makeJpeg(2600, 3600, { seed: 23 }), 'unused.jpg')
    const result = await hero.ensureHeroVariants(mediaId, 0.5)
    // 不是公開首頁的主視覺：橫幅做完即清除，只留整張圖
    expect(result.created).toEqual(['hero-0500-1920', 'hero-full-2400'])
    const rows = await heroRows(mediaId)
    expect(rows.map((row) => row.variant)).toEqual(['hero-full-2400'])
    await t.http().get(`/media/${mediaId}/hero-full-2400`).expect(404)
    const adminView = await actor.agent.get(`/media/${mediaId}/hero-full-2400`).expect(200)
    expect(adminView.headers['cache-control']).toBe('private, no-cache')

    await actor.agent.post(`/api/v1/admin/media/${mediaId}/trash`).send({}).expect(200)
    await actor.agent.delete(`/api/v1/admin/media/${mediaId}`).expect(204)
    expect(await t.prisma.mediaVariant.count({ where: { mediaId } })).toBe(0)
    expect(fileExists(rows[0].storageKey)).toBe(false)
  })
})
