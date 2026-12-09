import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import { expectStatus, loginActor, publicGet, readArray, runSeed, saveDraftOk, templePayload } from './support'

// T01：主祀、九位陪祀、四位護法及道長可依來源初始化；未審草稿不在匿名回應中。
// 另驗證 seed 可重複執行（不重複建立、不覆寫管理員已編輯的資料、不建立帳號）

const SEED_TIMEOUT = 300_000

const COMPANIONS = ['清水祖師', '東嶽大帝', '地藏王菩薩', '三奶夫人', '包府千歲', '濟公禪師', '魁星老爺', '朱熹夫子', '至聖先師']
const GUARDIANS = ['陰郊元帥', '黑虎將軍', '關平將軍', '周倉將軍']
const SERVICE_SLUGS = ['buyun-jigai', 'tianshe-caiku', 'fenghuang-guiren', 'qilin-wenchang', 'mingpan', 'jishi']
const SPECIAL_DATE_SERVICES = ['tianshe-caiku', 'fenghuang-guiren', 'qilin-wenchang']

// 原始資料中明確標示「供宮方審閱」的介紹草稿片段，不可出現在匿名回應
const UNREVIEWED_SNIPPETS = [
  '文衡聖帝為關聖帝君的尊號之一',
  '相傳為宋代福建高僧',
  '泰山之神',
  '以臨水夫人陳靖姑為首',
  '相傳為關聖帝君之子',
  '相傳為關聖帝君麾下部將',
]

describe('T01：初始資料', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
    await resetDatabase(t.prisma)
    runSeed()
  }, SEED_TIMEOUT)

  afterAll(async () => {
    await t.close()
  })

  async function counts() {
    return {
      entries: await t.prisma.contentEntry.count(),
      revisions: await t.prisma.contentRevision.count(),
      bookingServices: await t.prisma.bookingService.count(),
      adminUsers: await t.prisma.adminUser.count(),
      mediaRefs: await t.prisma.contentMediaRef.count(),
      entryRefs: await t.prisma.contentEntryRef.count(),
    }
  }

  it('T01 初始化主祀、九位陪祀、四位護法，匿名可見名稱與主祀的祖廟／奉祀數量', async () => {
    const response = await publicGet(t, 'deities')
    expectStatus(response, 200)
    const main = readArray(response.body, 'data', 'main')
    expect(main.map((deity) => readPath(deity, 'name'))).toEqual(['文衡聖帝'])
    expect(readPath(main[0], 'statueCount')).toBe(5)
    expect(readPath(main[0], 'ancestralTemple')).toBe('台南漚汪文衡殿')
    expect(readArray(response.body, 'data', 'companions').map((deity) => readPath(deity, 'name'))).toEqual(COMPANIONS)
    expect(readArray(response.body, 'data', 'guardians').map((deity) => readPath(deity, 'name'))).toEqual(GUARDIANS)
  })

  it('T01 未審閱的神明介紹只在草稿：匿名回應沒有，後台草稿保留', async () => {
    const deities = await publicGet(t, 'deities')
    const site = await publicGet(t, 'site')
    expectStatus(site, 200)
    for (const snippet of UNREVIEWED_SNIPPETS) {
      expect(JSON.stringify(deities.body)).not.toContain(snippet)
      expect(JSON.stringify(site.body)).not.toContain(snippet)
    }
    for (const group of ['main', 'companions', 'guardians']) {
      for (const deity of readArray(deities.body, 'data', group)) expect(readPath(deity, 'description')).toBeNull()
    }

    const main = await t.prisma.contentEntry.findMany({ where: { kind: 'DEITY' }, select: { draftPayload: true } })
    const drafts = JSON.stringify(main.map((row) => row.draftPayload))
    expect(drafts).toContain('文衡聖帝為關聖帝君的尊號之一')
  })

  it('T01 道長、宮廟、網站資訊與六項服務依來源初始化', async () => {
    const priests = await publicGet(t, 'priests')
    expectStatus(priests, 200)
    const priest = readArray(priests.body, 'data').find((item) => readPath(item, 'name') === '陳聖禾')
    expect(readPath(priest, 'daoName')).toBe('羅迺')
    expect(readPath(priest, 'lineage')).toBe('台北正一道派')

    const site = await publicGet(t, 'site')
    expectStatus(site, 200)
    expect(readPath(site.body, 'data', 'info', 'templeName')).toBe('南天宮道士壇・禾光道室')
    expect(readPath(site.body, 'data', 'info', 'shortName')).toBe('南天宮')
    expect(readPath(site.body, 'data', 'info', 'phoneDisplay')).toBe('0965-393-245')
    expect(readPath(site.body, 'data', 'info', 'phoneHref')).toBe('tel:+886965393245')
    expect(readPath(site.body, 'data', 'info', 'lineUrl')).toBe('https://lin.ee/4RnJgLD')
    expect(readPath(site.body, 'data', 'info', 'address')).toContain('景福街162號')
    expect(readPath(site.body, 'data', 'temple', 'lineage')).toBe('台北正一道派')
    expect(readPath(site.body, 'data', 'temple', 'mainDeity', 'name')).toBe('文衡聖帝')

    const keys = await t.prisma.contentEntry.findMany({
      where: { kind: { in: ['HOME', 'TEMPLE', 'SITE_SETTINGS'] } },
      select: { kind: true, key: true },
      orderBy: { kind: 'asc' },
    })
    expect(keys).toEqual([
      { kind: 'HOME', key: 'home' },
      { kind: 'TEMPLE', key: 'temple' },
      { kind: 'SITE_SETTINGS', key: 'site-settings' },
    ])

    const services = await t.prisma.bookingService.findMany({
      select: { code: true, specialDateOnly: true, contentEntry: { select: { slug: true, kind: true } } },
      orderBy: { code: 'asc' },
    })
    expect(services.map((service) => service.code)).toEqual([...SERVICE_SLUGS].sort())
    for (const service of services) {
      expect(service.contentEntry.kind).toBe('SERVICE')
      expect(service.contentEntry.slug).toBe(service.code)
      expect(service.specialDateOnly).toBe(SPECIAL_DATE_SERVICES.includes(service.code))
    }
  })

  it('T01 示範活動不當正式公告匯入，也不建立管理員帳號', async () => {
    const events = await publicGet(t, 'events')
    expectStatus(events, 200)
    expect(readArray(events.body, 'data', 'upcoming')).toHaveLength(0)
    expect(readArray(events.body, 'data', 'past')).toHaveLength(0)
    expect(await t.prisma.adminUser.count()).toBe(0)
  })

  it(
    'T01 seed 再次執行不重複建立資料，也不覆寫管理員已編輯的草稿',
    async () => {
      // 管理員先編輯宮廟草稿（保留 seed 的主祀引用，只改附名）
      const supervisor = await loginActor(t, 'SUPERVISOR')
      const temple = await t.prisma.contentEntry.findFirstOrThrow({
        where: { kind: 'TEMPLE', key: 'temple' },
        select: { id: true, draftVersion: true, draftPayload: true },
      })
      const mainDeityId = readPath(temple.draftPayload, 'mainDeityId')
      const editedPayload = templePayload({ subName: '管理員編輯的附名', mainDeityId: typeof mainDeityId === 'string' ? mainDeityId : null })
      const draftVersion = await saveDraftOk(supervisor.content, 'temple', temple.id, { expectedVersion: temple.draftVersion, payload: editedPayload })

      // 編輯後的狀態作為基準，再執行一次 seed
      const before = await counts()
      const ids = (await t.prisma.contentEntry.findMany({ select: { id: true }, orderBy: { id: 'asc' } })).map((row) => row.id)

      runSeed()

      const after = await counts()
      expect(after).toEqual(before)
      const idsAfter = (await t.prisma.contentEntry.findMany({ select: { id: true }, orderBy: { id: 'asc' } })).map((row) => row.id)
      expect(idsAfter).toEqual(ids)
      const templeAfter = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: temple.id }, select: { draftVersion: true, draftPayload: true } })
      expect(templeAfter.draftVersion).toBe(draftVersion)
      expect(readPath(templeAfter.draftPayload, 'subName')).toBe('管理員編輯的附名')
    },
    SEED_TIMEOUT,
  )
})

