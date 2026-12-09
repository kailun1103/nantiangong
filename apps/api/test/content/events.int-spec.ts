import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addDays, taipeiToday } from '../../src/common/time/taipei-time'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  type Actor,
  createEntry,
  createPublished,
  eventPayload,
  expectError,
  expectStatus,
  idOf,
  loginActor,
  publicGet,
  readArray,
  readNumber,
  uniqueSlug,
  versionOf,
} from './support'

// E01（API 部分）：新活動經草稿、預覽、發布後出現在公開列表與詳細；過去的活動歸入「已結束」。
// E02：複製、下架、封存不破壞原版本，不產生重複 slug；活動與預約時段各自獨立

describe('E01／E02：活動', () => {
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

  function titles(body: unknown, group: 'upcoming' | 'past'): unknown[] {
    return readArray(body, 'data', group).map((item) => readPath(item, 'title'))
  }

  it('E01 新活動：草稿 → 預覽 → 發布後出現在公開列表（即將舉行）與詳細', async () => {
    const slug = uniqueSlug('e01')
    const date = addDays(taipeiToday(), 14)
    const created = await admin.content.create('event', { slug, payload: eventPayload({ title: '秋季法會', date, startTime: '10:00', endTime: '12:00' }) })
    expectStatus(created, 201)
    const id = idOf(created)

    expectError(await publicGet(t, `events/${slug}`), 404, 'NOT_FOUND')
    const preview = await admin.content.preview('event', id)
    expectStatus(preview, 200)
    expect(readPath(preview.body, 'data', 'event', 'title')).toBe('秋季法會')
    expect(readPath(preview.body, 'data', 'event', 'upcoming')).toBe(true)

    expectStatus(await admin.content.submit('event', id, versionOf(created)), 200)
    const published = await supervisor.content.publish('event', id, await supervisor.content.version('event', id))
    expectStatus(published, 200)

    const list = await publicGet(t, 'events')
    expectStatus(list, 200)
    expect(titles(list.body, 'upcoming')).toEqual(['秋季法會'])
    expect(titles(list.body, 'past')).toEqual([])
    const item = readArray(list.body, 'data', 'upcoming')[0]
    expect(readPath(item, 'slug')).toBe(slug)
    expect(readPath(item, 'date')).toBe(date)
    expect(readPath(item, 'upcoming')).toBe(true)
    expect(readPath(item, 'isDemo')).toBe(false)

    const detail = await publicGet(t, `events/${slug}`)
    expectStatus(detail, 200)
    expect(readPath(detail.body, 'data', 'title')).toBe('秋季法會')
    expect(readPath(detail.body, 'data', 'startTime')).toBe('10:00')
    expect(readPath(detail.body, 'data', 'endTime')).toBe('12:00')
    expect(readPath(detail.body, 'data', 'description', 'type')).toBe('doc')
  })

  it('E01 依台北日期分類：過去日期歸入已結束（近的在前），未來日期為即將舉行（近的在前）；過去活動仍可公開查看', async () => {
    const today = taipeiToday()
    await createPublished(supervisor.content, 'event', eventPayload({ title: '上月法會', date: addDays(today, -30), startTime: null, endTime: null }), uniqueSlug('e01'))
    const pastSlug = uniqueSlug('e01')
    await createPublished(supervisor.content, 'event', eventPayload({ title: '昨日法會', date: addDays(today, -1), startTime: null, endTime: null }), pastSlug)
    await createPublished(supervisor.content, 'event', eventPayload({ title: '下週法會', date: addDays(today, 7) }), uniqueSlug('e01'))
    await createPublished(supervisor.content, 'event', eventPayload({ title: '明日法會', date: addDays(today, 1) }), uniqueSlug('e01'))
    // 未填時間的今日活動：整日，今天結束前仍為即將舉行
    await createPublished(supervisor.content, 'event', eventPayload({ title: '今日整日活動', date: today, startTime: null, endTime: null }), uniqueSlug('e01'))

    const list = await publicGet(t, 'events')
    expectStatus(list, 200)
    expect(titles(list.body, 'upcoming')).toEqual(['今日整日活動', '明日法會', '下週法會'])
    expect(titles(list.body, 'past')).toEqual(['昨日法會', '上月法會'])

    const past = await publicGet(t, `events/${pastSlug}`)
    expectStatus(past, 200)
    expect(readPath(past.body, 'data', 'upcoming')).toBe(false)
  })

  it('E01 公開排序與分類讀發布版本：草稿改日期不影響公開', async () => {
    const today = taipeiToday()
    const slug = uniqueSlug('e01')
    const entry = await createPublished(supervisor.content, 'event', eventPayload({ title: '日期待改', date: addDays(today, 5) }), slug)
    const saved = await supervisor.content.saveDraft('event', entry.id, {
      expectedVersion: entry.version,
      payload: eventPayload({ title: '日期待改', date: addDays(today, -5) }),
    })
    expectStatus(saved, 200)
    const list = await publicGet(t, 'events')
    expect(titles(list.body, 'upcoming')).toEqual(['日期待改'])
    expect(readPath(readArray(list.body, 'data', 'upcoming')[0], 'date')).toBe(addDays(today, 5))
  })

  it('E02 複製為新草稿：不沿用 slug 與公開狀態，原內容與版本不變，多次複製不產生重複 slug', async () => {
    const slug = uniqueSlug('e02')
    const original = await createPublished(supervisor.content, 'event', eventPayload({ title: '原活動' }), slug)
    const revisionsBefore = await t.prisma.contentRevision.findMany({ where: { entryId: original.id }, orderBy: { revisionNo: 'asc' } })

    const copies: string[] = []
    for (let i = 0; i < 2; i += 1) {
      const copy = await admin.content.duplicate('event', original.id)
      expectStatus(copy, 201)
      expect(idOf(copy)).not.toBe(original.id)
      expect(readPath(copy.body, 'data', 'published')).toBeNull()
      expect(readPath(copy.body, 'data', 'slug')).not.toBe(slug)
      expect(readPath(copy.body, 'data', 'slugEditable')).toBe(true)
      expect(String(readPath(copy.body, 'data', 'draft', 'title'))).toContain('原活動')
      copies.push(idOf(copy))
    }

    const rows = await t.prisma.contentEntry.findMany({ where: { kind: 'EVENT' }, select: { id: true, slug: true } })
    const slugs = rows.map((row) => row.slug).filter((value): value is string => value !== null)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(await t.prisma.contentRevision.findMany({ where: { entryId: original.id }, orderBy: { revisionNo: 'asc' } })).toEqual(revisionsBefore)
    for (const id of copies) expect(await t.prisma.contentRevision.count({ where: { entryId: id, source: 'PUBLISH' } })).toBe(0)

    // 公開仍只有原活動
    const list = await publicGet(t, 'events')
    expect(titles(list.body, 'upcoming')).toEqual(['原活動'])
  })

  it('E02 建立重複 slug 被拒，資料庫只有一筆', async () => {
    const slug = uniqueSlug('e02')
    await createEntry(supervisor.content, 'event', eventPayload({ title: '先建立' }), slug)
    const duplicate = await admin.content.create('event', { slug, payload: eventPayload({ title: '後建立' }) })
    expect([400, 409], JSON.stringify(duplicate.body)).toContain(duplicate.status)
    expect(await t.prisma.contentEntry.count({ where: { kind: 'EVENT', slug } })).toBe(1)

    // 改名為已存在的 slug 同樣被拒
    const other = await createEntry(admin.content, 'event', eventPayload({ title: '另一筆' }), uniqueSlug('e02'))
    const rename = await admin.content.saveDraft('event', other.id, { expectedVersion: other.version, payload: eventPayload(), slug })
    expect([400, 409], JSON.stringify(rename.body)).toContain(rename.status)
    expect(await t.prisma.contentEntry.count({ where: { kind: 'EVENT', slug } })).toBe(1)
  })

  it('E02 下架與封存保留所有版本快照', async () => {
    const original = await createPublished(supervisor.content, 'event', eventPayload({ title: '將封存' }), uniqueSlug('e02'))
    const revisionsBefore = await t.prisma.contentRevision.findMany({ where: { entryId: original.id }, orderBy: { revisionNo: 'asc' } })
    const unpublished = await supervisor.content.unpublish('event', original.id, { expectedVersion: original.version, reason: '延期' })
    expectStatus(unpublished, 200)
    const archived = await supervisor.content.archive('event', original.id, { expectedVersion: versionOf(unpublished), reason: '取消' })
    expectStatus(archived, 200)
    const revisionsAfter = await t.prisma.contentRevision.findMany({ where: { entryId: original.id }, orderBy: { revisionNo: 'asc' } })
    expect(revisionsAfter.slice(0, revisionsBefore.length)).toEqual(revisionsBefore)
    const list = await supervisor.content.revisions('event', original.id)
    expectStatus(list, 200)
    expect(readNumber(list.body, 'meta', 'total')).toBe(revisionsAfter.length)
    expect(readArray(list.body, 'data').map((row) => readPath(row, 'id'))).toContain(original.revisionId)
  })

  it('E02 活動與預約時段各自獨立：建立與發布活動不會建立或開放時段、預約服務', async () => {
    const slotsBefore = await t.prisma.appointmentSlot.count()
    const servicesBefore = await t.prisma.bookingService.count()
    await createPublished(supervisor.content, 'event', eventPayload({ title: '不開時段的法會' }), uniqueSlug('e02'))
    expect(await t.prisma.appointmentSlot.count()).toBe(slotsBefore)
    expect(await t.prisma.bookingService.count()).toBe(servicesBefore)
  })
})
