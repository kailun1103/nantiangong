import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  type Actor,
  createMedia,
  expectStatus,
  imageRef,
  loginActor,
  publicGet,
  publishEntry,
  publishSingletons,
  saveDraftOk,
  siteSettingsPayload,
  templePayload,
} from './support'

// H02（API 部分）：發布新電話／宮名後，公開聚合資料一併更新，沒有殘留舊值；衍生欄位由規範欄位計算。
// W02（API 部分）：站台設定草稿不影響公開資訊；預設 SEO／OG 由已發布資料產生。SSR head 與 canonical 由 E2E 驗證

describe('H02／W02：網站資訊與宮廟共同資料', () => {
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

  it('H02 發布新電話與宮名後，公開聚合資料全部更新（含 tel 連結），沒有殘留舊值', async () => {
    const site = await publishSingletons(t, supervisor.content)
    const before = await publicGet(t, 'site')
    expectStatus(before, 200)
    expect(readPath(before.body, 'data', 'info', 'phoneDisplay')).toBe('0965-393-245')
    expect(readPath(before.body, 'data', 'info', 'phoneHref')).toBe('tel:+886965393245')

    const settingsVersion = await saveDraftOk(admin.content, 'site-settings', site.settings.id, {
      expectedVersion: site.settings.version,
      payload: siteSettingsPayload({ phoneDisplay: '02-2345-6789', phoneTel: '+886223456789' }),
    })
    const templeVersion = await saveDraftOk(admin.content, 'temple', site.temple.id, {
      expectedVersion: site.temple.version,
      payload: templePayload({ name: '新宮名道壇', shortName: '新宮名' }),
    })
    // 尚未發布：公開仍是舊值
    const draftOnly = await publicGet(t, 'site')
    expect(readPath(draftOnly.body, 'data', 'info', 'phoneDisplay')).toBe('0965-393-245')
    expect(JSON.stringify(draftOnly.body)).not.toContain('新宮名')

    await publishEntry(supervisor.content, 'site-settings', site.settings.id, settingsVersion)
    await publishEntry(supervisor.content, 'temple', site.temple.id, templeVersion)

    const after = await publicGet(t, 'site')
    expectStatus(after, 200)
    expect(readPath(after.body, 'data', 'info', 'phoneDisplay')).toBe('02-2345-6789')
    expect(readPath(after.body, 'data', 'info', 'phoneHref')).toBe('tel:+886223456789')
    expect(readPath(after.body, 'data', 'info', 'templeName')).toBe('新宮名道壇')
    expect(readPath(after.body, 'data', 'info', 'shortName')).toBe('新宮名')
    expect(readPath(after.body, 'data', 'temple', 'name')).toBe('新宮名道壇')
    const text = JSON.stringify(after.body)
    expect(text).not.toContain('0965-393-245')
    expect(text).not.toContain('886965393245')
    // 宮名相關欄位不殘留舊名（站台 SEO 預設描述是另一個欄位，不在此檢查）
    const nameFields = JSON.stringify([readPath(after.body, 'data', 'info'), readPath(after.body, 'data', 'temple')])
    expect(nameFields).not.toContain('南天宮道士壇')
  })

  it('H02 地址與地圖連結由規範欄位計算', async () => {
    const site = await publishSingletons(t, supervisor.content)
    const version = await saveDraftOk(supervisor.content, 'site-settings', site.settings.id, {
      expectedVersion: site.settings.version,
      payload: siteSettingsPayload({
        address: { line1: '新北市新店區', line2: '中正路1號', floor: '3樓' },
        mapQuery: '新北市新店區中正路1號',
      }),
    })
    await publishEntry(supervisor.content, 'site-settings', site.settings.id, version)
    const response = await publicGet(t, 'site')
    expectStatus(response, 200)
    const address = String(readPath(response.body, 'data', 'info', 'address'))
    expect(address).toContain('新北市新店區')
    expect(address).toContain('中正路1號')
    expect(address).toContain('3樓')
    const query = encodeURIComponent('新北市新店區中正路1號')
    expect(String(readPath(response.body, 'data', 'info', 'mapsEmbedUrl'))).toContain(query)
    expect(String(readPath(response.body, 'data', 'info', 'mapsDirectionsUrl'))).toContain(query)
    expect(JSON.stringify(response.body)).not.toContain('景福街')
  })

  it('W02 站台設定草稿不影響公開資訊；預設 SEO 與 OG 圖由已發布版本產生', async () => {
    const ogMedia = await createMedia(t)
    const draftOgMedia = await createMedia(t)
    const site = await publishSingletons(t, supervisor.content, {
      settings: siteSettingsPayload({ seo: { siteTitle: '公開站名', description: '公開描述', ogImage: imageRef(ogMedia, '分享圖') } }),
    })
    const before = await publicGet(t, 'site')
    expectStatus(before, 200)
    expect(readPath(before.body, 'data', 'seo', 'siteTitle')).toBe('公開站名')
    expect(readPath(before.body, 'data', 'seo', 'description')).toBe('公開描述')
    expect(readPath(before.body, 'data', 'seo', 'ogImage', 'mediaId')).toBe(ogMedia)
    expect(String(readPath(before.body, 'data', 'seo', 'ogImage', 'src'))).toMatch(new RegExp(`^/media/${ogMedia}/w`))

    // 草稿改 SEO、LINE、Instagram、Facebook、預約告知：公開不變
    const draftVersion = await saveDraftOk(admin.content, 'site-settings', site.settings.id, {
      expectedVersion: site.settings.version,
      payload: siteSettingsPayload({
        lineUrl: 'https://lin.ee/draftOnly',
        instagramAccounts: [
          { label: '草稿帳號', url: 'https://www.instagram.com/draftIg/' },
          { label: '', url: 'https://www.instagram.com/draftIg2/' },
        ],
        facebookAccounts: [{ label: '草稿臉書', url: 'https://www.facebook.com/draftFb/' }],
        bookingNotice: '草稿告知',
        seo: { siteTitle: '草稿站名', description: '草稿描述', ogImage: imageRef(draftOgMedia) },
      }),
    })
    const during = await publicGet(t, 'site')
    expectStatus(during, 200)
    expect(readPath(during.body, 'data', 'seo', 'siteTitle')).toBe('公開站名')
    expect(readPath(during.body, 'data', 'seo', 'ogImage', 'mediaId')).toBe(ogMedia)
    const duringText = JSON.stringify(during.body)
    for (const value of ['草稿站名', '草稿描述', 'draftOnly', 'draftIg', '草稿帳號', 'draftFb', '草稿臉書', '草稿告知', draftOgMedia]) expect(duringText).not.toContain(value)
    expect(readPath(during.body, 'data', 'info', 'instagramAccounts')).toEqual([])
    expect(readPath(during.body, 'data', 'info', 'facebookAccounts')).toEqual([])

    // 登入預覽可看到草稿
    const preview = await admin.content.preview('site-settings', site.settings.id)
    expectStatus(preview, 200)
    expect(readPath(preview.body, 'data', 'site', 'seo', 'siteTitle')).toBe('草稿站名')
    expect(readPath(preview.body, 'data', 'site', 'info', 'lineUrl')).toBe('https://lin.ee/draftOnly')

    // 發布後才生效
    await publishEntry(supervisor.content, 'site-settings', site.settings.id, draftVersion)
    const after = await publicGet(t, 'site')
    expect(readPath(after.body, 'data', 'seo', 'siteTitle')).toBe('草稿站名')
    expect(readPath(after.body, 'data', 'seo', 'description')).toBe('草稿描述')
    expect(readPath(after.body, 'data', 'seo', 'ogImage', 'mediaId')).toBe(draftOgMedia)
    expect(readPath(after.body, 'data', 'info', 'lineUrl')).toBe('https://lin.ee/draftOnly')
    expect(readPath(after.body, 'data', 'info', 'instagramAccounts')).toEqual([
      { label: '草稿帳號', url: 'https://www.instagram.com/draftIg/' },
      { label: '', url: 'https://www.instagram.com/draftIg2/' },
    ])
    expect(readPath(after.body, 'data', 'info', 'facebookAccounts')).toEqual([
      { label: '草稿臉書', url: 'https://www.facebook.com/draftFb/' },
    ])
    expect(readPath(after.body, 'data', 'bookingNotice')).toBe('草稿告知')
  })

  it('W02 單頁 SEO 未填時為 null（由頁面標題、摘要與站台預設衍生），不會帶出草稿值', async () => {
    await publishSingletons(t, supervisor.content)
    const response = await publicGet(t, 'site')
    expectStatus(response, 200)
    expect(readPath(response.body, 'data', 'home', 'seo', 'title')).toBeNull()
    expect(readPath(response.body, 'data', 'home', 'seo', 'description')).toBeNull()
    expect(readPath(response.body, 'data', 'home', 'seo', 'ogImage')).toBeNull()
  })
})
