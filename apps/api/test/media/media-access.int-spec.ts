import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createAdminUser, createTestApp, errorCode, loginAs, readString, resetDatabase, type TestApp } from '../helpers'
import { addMediaRef, createContentFixture, makeJpeg, uploadImage } from './media-fixtures'

describe('媒體圖片端點與原檔權限（M05）', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
  })
  afterAll(async () => {
    await t.close()
  })
  beforeEach(() => resetDatabase(t.prisma))

  it('匿名只能取目前公開版本引用的衍生圖；草稿、歷史版本、未引用與原檔一律拒絕', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const published = await uploadImage(agent, await makeJpeg(640, 480, { seed: 1 }), 'published.jpg')
    const draftOnly = await uploadImage(agent, await makeJpeg(640, 480, { seed: 2 }), 'draft.jpg')
    const oldRevision = await uploadImage(agent, await makeJpeg(640, 480, { seed: 3 }), 'old.jpg')
    const unused = await uploadImage(agent, await makeJpeg(640, 480, { seed: 4 }), 'unused.jpg')

    const live = await createContentFixture(t.prisma, { published: true })
    await addMediaRef(t.prisma, live, published, 'REVISION')
    await addMediaRef(t.prisma, live, draftOnly, 'DRAFT')
    const unpublished = await createContentFixture(t.prisma, { published: false })
    await addMediaRef(t.prisma, unpublished, oldRevision, 'REVISION')

    const anonymous = t.http
    const ok = await anonymous().get(`/media/${published}/w960`).expect(200)
    expect(ok.headers['content-type']).toBe('image/webp')
    expect(ok.headers['cache-control']).toBe('public, max-age=3600')
    expect(ok.headers['x-content-type-options']).toBe('nosniff')
    const etag = ok.headers.etag
    expect(etag).toMatch(/^"[0-9a-f-]{36}"$/)
    const notModified = await anonymous().get(`/media/${published}/w960`).set('If-None-Match', String(etag))
    expect(notModified.status).toBe(304)

    for (const id of [draftOnly, oldRevision, unused]) {
      const denied = await anonymous().get(`/media/${id}/w400`)
      expect(denied.status).toBe(404)
      expect(denied.headers['cache-control']).toBe('no-store')
      expect(errorCode(denied.body)).toBe('NOT_FOUND')
    }
    // 不存在的規格、非 UUID、/api/v1 前綴下都沒有圖片
    await anonymous().get(`/media/${published}/original`).expect(404)
    await anonymous().get('/media/not-a-uuid/w400').expect(404)
    await anonymous().get(`/api/v1/media/${published}/w400`).expect(404)

    // 原檔只能登入後下載
    const anonOriginal = await anonymous().get(`/api/v1/admin/media/${published}/original`)
    expect(anonOriginal.status).toBe(401)

    // 管理員可取草稿專用圖（私人快取）與原檔
    const adminDraft = await agent.get(`/media/${draftOnly}/w400`).expect(200)
    expect(adminDraft.headers['cache-control']).toBe('private, no-cache')
    const original = await agent.get(`/api/v1/admin/media/${published}/original`).buffer(true).parse((res, done) => {
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => chunks.push(chunk))
      res.on('end', () => done(null, Buffer.concat(chunks)))
    })
    expect(original.status).toBe(200)
    expect(original.headers['content-type']).toBe('image/jpeg')
    expect(original.headers['content-disposition']).toContain("filename*=UTF-8''published.jpg")
    const asset = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: published } })
    const stored = readFileSync(join(t.config.storage.mediaRoot, ...asset.storageKey.split('/')))
    expect(Buffer.isBuffer(original.body) && original.body.equals(stored)).toBe(true)
  })

  it('下架後匿名立即無法取用（帶 If-None-Match 也先檢查權限）', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const id = await uploadImage(agent, await makeJpeg(300, 300, { seed: 9 }), 'event.jpg')
    const live = await createContentFixture(t.prisma, { published: true })
    await addMediaRef(t.prisma, live, id, 'REVISION')

    const first = await t.http().get(`/media/${id}/w400`).expect(200)
    await t.prisma.contentEntry.update({ where: { id: live.entryId }, data: { publishedRevisionId: null } })
    const after = await t.http().get(`/media/${id}/w400`).set('If-None-Match', String(first.headers.etag))
    expect(after.status).toBe(404)
  })

  it('原檔下載檔名的副檔名依實際格式：JPEG 後面夾帶 HTML 並命名為 .html，下載時補上 .jpg', async () => {
    const { agent } = await loginAs(t, await createAdminUser(t.prisma))
    const polyglot = Buffer.concat([await makeJpeg(120, 80, { seed: 11 }), Buffer.from('<html><script>alert(1)</script></html>')])
    const id = await uploadImage(agent, polyglot, 'evil.html')
    const original = await agent.get(`/api/v1/admin/media/${id}/original`).expect(200)
    expect(original.headers['content-type']).toBe('image/jpeg')
    expect(original.headers['content-disposition']).toBe(`attachment; filename="evil.html.jpg"; filename*=UTF-8''evil.html.jpg`)
    // 後台顯示的原檔名保持使用者上傳時的名稱
    const detail = await agent.get(`/api/v1/admin/media/${id}`).expect(200)
    expect(readString(detail.body, 'data', 'originalFilename')).toBe('evil.html')
  })

  it('停用帳號的 session 不能再取草稿圖片', async () => {
    const user = await createAdminUser(t.prisma)
    const { agent } = await loginAs(t, user)
    const id = await uploadImage(agent, await makeJpeg(200, 200, { seed: 10 }), 'private.jpg')
    await agent.get(`/media/${id}/w400`).expect(200)
    await t.prisma.adminUser.update({ where: { id: user.id }, data: { status: 'DISABLED' } })
    await agent.get(`/media/${id}/w400`).expect(404)
  })
})
