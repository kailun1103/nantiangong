import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runContentSeed } from '../../prisma/seed-data/content-seed'
import { DEMO_EVENTS, DEMO_SLOT_DAYS, DEMO_SLOT_NOTE, DEMO_SLOT_TIMES, DEMO_TITLE_PREFIX } from '../../prisma/seed-data/demo-content'
import { runDemoSeed } from '../../prisma/seed-data/demo-seed'
import { ORIGINAL_DEITIES, ORIGINAL_SERVICES } from '../../prisma/seed-data/original-content'
import { findRepoRoot } from '../../src/config/repo-root'
import type { PrismaService } from '../../src/database/prisma.service'
import { AuditService } from '../../src/modules/audit/audit.service'
import { isRecord } from '../../src/modules/content/validation/payload-validation'
import { createAdminUser, createTestApp, loginAs, readPath, resetDatabase, type TestApp } from '../helpers'

// T01：初始資料可依來源初始化、可重複執行、未審草稿不出現在匿名公開 API；以及示範資料的標示

interface Counts {
  entries: number
  revisions: number
  bookingServices: number
  bookingEnabled: number
  bookingVersionSum: number
  draftVersionSum: number
  entryRefs: number
  mediaRefs: number
  slots: number
  slotServices: number
  adminUsers: number
  auditLogs: number
}

async function counts(prisma: PrismaService): Promise<Counts> {
  const [entries, revisions, bookingServices, bookingEnabled, bookingVersion, draftVersion, entryRefs, mediaRefs, slots, slotServices, adminUsers, auditLogs] =
    await Promise.all([
      prisma.contentEntry.count(),
      prisma.contentRevision.count(),
      prisma.bookingService.count(),
      prisma.bookingService.count({ where: { bookingEnabled: true } }),
      prisma.bookingService.aggregate({ _sum: { version: true } }),
      prisma.contentEntry.aggregate({ _sum: { draftVersion: true } }),
      prisma.contentEntryRef.count(),
      prisma.contentMediaRef.count(),
      prisma.appointmentSlot.count(),
      prisma.slotService.count(),
      prisma.adminUser.count(),
      prisma.auditLog.count(),
    ])
  return {
    entries,
    revisions,
    bookingServices,
    bookingEnabled,
    bookingVersionSum: bookingVersion._sum.version ?? 0,
    draftVersionSum: draftVersion._sum.draftVersion ?? 0,
    entryRefs,
    mediaRefs,
    slots,
    slotServices,
    adminUsers,
    auditLogs,
  }
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error(`預期陣列，實際為：${JSON.stringify(value)}`)
  return value
}

function names(value: unknown): unknown[] {
  return list(value).map((item) => readPath(item, 'name'))
}

const DRAFT_TEXTS = ORIGINAL_DEITIES.flatMap((deity) => (deity.draft === undefined ? [] : [deity.draft]))

describe('初始資料 seed', () => {
  let t: TestApp
  let audit: AuditService

  beforeAll(async () => {
    t = await createTestApp()
    audit = t.app.get(AuditService)
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
  })

  it('T01：依原資料建立主祀、九位陪祀、四位護法、道長、六項服務與單筆內容，並可經公開 API 讀取', async () => {
    const report = await runContentSeed({ prisma: t.prisma, audit })
    expect(report.entries).toHaveLength(24)
    expect(report.entries.every((entry) => entry.outcome === 'created' && entry.published)).toBe(true)
    expect(report.bookingServicesCreated).toEqual(ORIGINAL_SERVICES.map((service) => service.slug))
    expect(report.warnings).toEqual([])

    const deities = await t.http().get('/api/v1/public/deities').expect(200)
    const main = list(readPath(deities.body, 'data', 'main'))
    expect(main).toEqual([
      expect.objectContaining({ slug: 'wenheng', name: '文衡聖帝', category: 'MAIN', statueCount: 5, ancestralTemple: '台南漚汪文衡殿', description: null }),
    ])
    expect(names(readPath(deities.body, 'data', 'companions'))).toEqual([
      '清水祖師',
      '東嶽大帝',
      '地藏王菩薩',
      '三奶夫人',
      '包府千歲',
      '濟公禪師',
      '魁星老爺',
      '朱熹夫子',
      '至聖先師',
    ])
    expect(names(readPath(deities.body, 'data', 'guardians'))).toEqual(['陰郊元帥', '黑虎將軍', '關平將軍', '周倉將軍'])

    const priests = await t.http().get('/api/v1/public/priests').expect(200)
    expect(list(readPath(priests.body, 'data'))).toEqual([
      expect.objectContaining({ slug: 'chen-shenghe', name: '陳聖禾', daoName: '羅迺', lineage: '台北正一道派', bio: null, image: null }),
    ])

    const services = await t.http().get('/api/v1/public/services').expect(200)
    const serviceItems = list(readPath(services.body, 'data'))
    expect(serviceItems.map((item) => readPath(item, 'slug'))).toEqual(ORIGINAL_SERVICES.map((service) => service.slug))
    for (const [index, item] of serviceItems.entries()) {
      const original = ORIGINAL_SERVICES[index]
      expect(item).toEqual(
        expect.objectContaining({
          name: original?.name,
          mark: original?.mark,
          tagline: original?.tagline,
          booking: expect.objectContaining({ enabled: false, specialDateOnly: original?.specialDateOnly }),
        }),
      )
    }
    // 未確認的費用與時間保留空值
    const detail = await t.http().get('/api/v1/public/services/buyun-jigai').expect(200)
    expect(readPath(detail.body, 'data')).toEqual(expect.objectContaining({ fee: null, duration: null, suitableFor: [], preparation: [], intro: null }))

    const site = await t.http().get('/api/v1/public/site').expect(200)
    expect(readPath(site.body, 'data', 'temple')).toEqual(
      expect.objectContaining({
        name: '南天宮道士壇・禾光道室',
        shortName: '南天宮',
        subName: '道士壇・禾光道室',
        lineage: '台北正一道派',
        principles: ['仁', '義', '禮', '智', '信'],
        mainDeity: expect.objectContaining({ slug: 'wenheng', statueCount: 5, ancestralTemple: '台南漚汪文衡殿', description: null }),
      }),
    )
    expect(readPath(site.body, 'data', 'info')).toEqual(
      expect.objectContaining({
        phoneDisplay: '0965-393-245',
        phoneHref: 'tel:+886965393245',
        lineUrl: 'https://lin.ee/4RnJgLD',
        instagramAccounts: [],
        facebookAccounts: [],
        address: '台北市文山區景福街162號2樓',
        mapQuery: '台北市文山區景福街162號',
        openingHours: null,
        parking: null,
      }),
    )
    expect(readPath(site.body, 'data', 'home', 'tagline')).toBe('守仁義禮智信，\n在日常裡安頓身心。')
    expect(readPath(site.body, 'data', 'home', 'featuredPriests')).toEqual([expect.objectContaining({ name: '陳聖禾' })])
    expect(readPath(site.body, 'data', 'home', 'sections')).toEqual(['hero', 'intro', 'services', 'events', 'priest', 'contact'])
    expect(readPath(site.body, 'data', 'seo', 'siteTitle')).toBe('南天宮道士壇・禾光道室')

    // 正式 seed 不匯入任何活動（officialEvents 為空、demoEvents 不當正式公告）
    const events = await t.http().get('/api/v1/public/events').expect(200)
    expect(readPath(events.body, 'data')).toEqual({ upcoming: [], past: [] })

    // 引用以後端產生的 refs 追蹤；沒有任何媒體引用；不建立管理員
    const after = await counts(t.prisma)
    expect(after).toEqual(expect.objectContaining({ entries: 24, revisions: 24, bookingServices: 6, bookingEnabled: 0, entryRefs: 4, mediaRefs: 0, adminUsers: 0 }))
    const temple = await t.prisma.contentEntry.findUniqueOrThrow({ where: { kind_key: { kind: 'TEMPLE', key: 'temple' } } })
    const wenheng = await t.prisma.contentEntry.findUniqueOrThrow({ where: { kind_key: { kind: 'DEITY', key: 'wenheng' } } })
    expect(temple.firstPublishedAt).not.toBeNull()
    expect(await t.prisma.contentEntryRef.count({ where: { entryId: temple.id, targetEntryId: wenheng.id, fieldPath: 'mainDeityId' } })).toBe(2)
    const sources = await t.prisma.contentRevision.groupBy({ by: ['source'], _count: { _all: true } })
    expect(sources).toEqual([{ source: 'SEED', _count: { _all: 24 } }])
  })

  it('T01：再次執行不產生重複內容、版本、預約服務或帳號', async () => {
    await runContentSeed({ prisma: t.prisma, audit })
    const first = await counts(t.prisma)
    const report = await runContentSeed({ prisma: t.prisma, audit })
    expect(report.entries.every((entry) => entry.outcome === 'existing')).toBe(true)
    expect(report.bookingServicesCreated).toEqual([])
    expect(await counts(t.prisma)).toEqual(first)
  })

  it('T01：未審閱的神明介紹只在草稿；匿名公開 API 看不到，後台草稿保留並標示未發布變更', async () => {
    await runContentSeed({ prisma: t.prisma, audit })

    const publicBodies = await Promise.all(
      ['/api/v1/public/deities', '/api/v1/public/site', '/api/v1/public/priests', '/api/v1/public/services'].map(async (path) =>
        JSON.stringify((await t.http().get(path).expect(200)).body),
      ),
    )
    for (const text of DRAFT_TEXTS) {
      for (const body of publicBodies) expect(body).not.toContain(text)
    }
    // 草稿預覽需要登入
    const qingshui = await t.prisma.contentEntry.findUniqueOrThrow({
      where: { kind_key: { kind: 'DEITY', key: 'qingshui' } },
      include: { publishedRevision: true },
    })
    await t.http().get(`/api/v1/admin/content/deity/${qingshui.id}`).expect(401)
    await t.http().get(`/api/v1/admin/content/deity/${qingshui.id}/preview`).expect(401)

    // 資料庫：發布版本 description 為 null，草稿含原文字
    expect(readPath(qingshui.publishedRevision?.payload, 'description')).toBeNull()
    const qingshuiDraft = ORIGINAL_DEITIES.find((deity) => deity.id === 'qingshui')?.draft ?? '（缺少原文字）'
    expect(JSON.stringify(qingshui.draftPayload)).toContain(qingshuiDraft)

    const admin = await createAdminUser(t.prisma, { role: 'SUPERVISOR' })
    const { agent } = await loginAs(t, admin)
    const detail = await agent.get(`/api/v1/admin/content/deity/${qingshui.id}`).expect(200)
    expect(readPath(detail.body, 'data', 'hasUnpublishedChanges')).toBe(true)
    expect(readPath(detail.body, 'data', 'published', 'payload', 'description')).toBeNull()
    expect(JSON.stringify(readPath(detail.body, 'data', 'draft', 'description'))).toContain(qingshuiDraft)

    // 沒有草稿文字的護法：草稿與發布版本相同
    const yinjiao = await t.prisma.contentEntry.findUniqueOrThrow({ where: { kind_key: { kind: 'DEITY', key: 'yinjiao' } } })
    const yinjiaoDetail = await agent.get(`/api/v1/admin/content/deity/${yinjiao.id}`).expect(200)
    expect(readPath(yinjiaoDetail.body, 'data', 'hasUnpublishedChanges')).toBe(false)
  })

  it('不覆寫已存在的內容：後台修改、下架或先建立的同代稱內容都保持原狀', async () => {
    // 後台先建立了同代稱的服務（沒有 key、也還沒有預約設定）
    const manual = await t.prisma.contentEntry.create({
      data: { kind: 'SERVICE', slug: 'mingpan', draftPayload: { kind: 'SERVICE', name: '後台自建' } },
    })
    await runContentSeed({ prisma: t.prisma, audit })
    expect(await t.prisma.contentEntry.count({ where: { kind: 'SERVICE' } })).toBe(6)
    const manualAfter = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: manual.id }, include: { bookingService: true } })
    expect(manualAfter.key).toBeNull()
    expect(manualAfter.publishedRevisionId).toBeNull()
    expect(readPath(manualAfter.draftPayload, 'name')).toBe('後台自建')
    // 缺少的預約設定補上，code 沿用原 slug、預約關閉
    expect(manualAfter.bookingService).toEqual(expect.objectContaining({ code: 'mingpan', bookingEnabled: false, specialDateOnly: false }))

    // 模擬後台編輯草稿與下架
    const settings = await t.prisma.contentEntry.findUniqueOrThrow({ where: { kind_key: { kind: 'SITE_SETTINGS', key: 'site-settings' } } })
    if (!isRecord(settings.draftPayload)) throw new Error('網站資訊草稿不是物件')
    const edited = { ...settings.draftPayload, phoneDisplay: '02-0000-0000' }
    await t.prisma.contentEntry.update({ where: { id: settings.id }, data: { draftPayload: edited, draftVersion: 2 } })
    const jishi = await t.prisma.contentEntry.findUniqueOrThrow({ where: { kind_key: { kind: 'SERVICE', key: 'jishi' } } })
    await t.prisma.contentEntry.update({ where: { id: jishi.id }, data: { publishedRevisionId: null } })
    const before = await counts(t.prisma)

    await runContentSeed({ prisma: t.prisma, audit })
    expect(await counts(t.prisma)).toEqual(before)
    const settingsAfter = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: settings.id } })
    expect(readPath(settingsAfter.draftPayload, 'phoneDisplay')).toBe('02-0000-0000')
    expect(settingsAfter.draftVersion).toBe(2)
    expect((await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: jishi.id } })).publishedRevisionId).toBeNull()
  })

  it('seed-demo：示範活動標示 isDemo 與「示範」並已發布、開啟預約、建立未來示範時段；重跑不重複', async () => {
    const now = new Date()
    const report = await runDemoSeed({ prisma: t.prisma, audit, now })
    expect(report.events).toHaveLength(DEMO_EVENTS.length)
    expect(report.events.every((entry) => entry.outcome === 'created' && entry.published)).toBe(true)
    expect(report.bookingEnabled).toHaveLength(ORIGINAL_SERVICES.length)
    expect(report.slotsCreated).toBe(DEMO_SLOT_DAYS * DEMO_SLOT_TIMES.length)

    const events = await t.prisma.contentEntry.findMany({ where: { kind: 'EVENT' }, include: { publishedRevision: true } })
    expect(events).toHaveLength(DEMO_EVENTS.length)
    for (const event of events) {
      expect(event.publishedRevision?.source).toBe('SEED')
      expect(event.firstPublishedAt).not.toBeNull()
      const payload = event.publishedRevision?.payload
      expect(readPath(payload, 'isDemo')).toBe(true)
      expect(String(readPath(payload, 'title'))).toMatch(new RegExp(`^${DEMO_TITLE_PREFIX}`))
      expect(String(readPath(payload, 'summary'))).toContain('示範')
    }

    // 公開活動全部標示示範；依日期分為即將舉行與已結束
    const publicEvents = await t.http().get('/api/v1/public/events').expect(200)
    const upcoming = list(readPath(publicEvents.body, 'data', 'upcoming'))
    const past = list(readPath(publicEvents.body, 'data', 'past'))
    expect(upcoming).toHaveLength(3)
    expect(past).toHaveLength(2)
    for (const item of [...upcoming, ...past]) expect(readPath(item, 'isDemo')).toBe(true)

    // 時段：全部在未來、標示示範；特殊日期服務只加入指定的兩個時段
    const slots = await t.prisma.appointmentSlot.findMany({ include: { slotServices: true } })
    expect(slots.every((slot) => slot.startsAt.getTime() > now.getTime() && slot.internalNote === DEMO_SLOT_NOTE && slot.capacity === 1)).toBe(true)
    const tianshe = await t.prisma.bookingService.findUniqueOrThrow({ where: { code: 'tianshe-caiku' } })
    const buyun = await t.prisma.bookingService.findUniqueOrThrow({ where: { code: 'buyun-jigai' } })
    expect(await t.prisma.slotService.count({ where: { serviceId: tianshe.id } })).toBe(2)
    expect(await t.prisma.slotService.count({ where: { serviceId: buyun.id } })).toBe(slots.length)
    expect(tianshe.bookingEnabled).toBe(true)

    // 民眾可在公開窗口內看到可申請的時段
    const publicSlots = await t.http().get('/api/v1/slots').query({ serviceId: buyun.id }).expect(200)
    expect(list(readPath(publicSlots.body, 'data', 'slots')).length).toBeGreaterThan(0)

    const first = await counts(t.prisma)
    expect(first.adminUsers).toBe(0)
    const again = await runDemoSeed({ prisma: t.prisma, audit, now })
    expect(again.events.every((entry) => entry.outcome === 'existing')).toBe(true)
    expect(again.bookingEnabled).toEqual([])
    expect(again.slotsCreated).toBe(0)
    expect(await counts(t.prisma)).toEqual(first)
  })

  it('CLI：db:seed 與 db:seed:demo 指令可執行，重跑不重複', { timeout: 600_000 }, async () => {
    const run = (script: string): string => {
      const result = spawnSync(process.execPath, ['-r', '@swc-node/register', script], {
        cwd: join(findRepoRoot(), 'apps', 'api'),
        env: process.env,
        encoding: 'utf8',
        timeout: 240_000,
      })
      if (result.error) throw result.error
      if (result.status !== 0) throw new Error(`${script} 失敗（exit ${String(result.status)}）：\n${result.stdout}\n${result.stderr}`)
      return result.stdout
    }
    expect(run('prisma/seed.ts')).toContain('新建立 24 筆')
    const afterSeed = await counts(t.prisma)
    expect(run('prisma/seed.ts')).toContain('已存在而略過 24 筆')
    expect(await counts(t.prisma)).toEqual(afterSeed)
    expect(run('prisma/seed-demo.ts')).toContain(`示範活動：新建立並發布 ${DEMO_EVENTS.length} 筆`)
    const afterDemo = await counts(t.prisma)
    expect(run('prisma/seed-demo.ts')).toContain('示範時段：新建立 0 個')
    expect(await counts(t.prisma)).toEqual(afterDemo)
  })
})
