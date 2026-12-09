import type { Response } from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  type Actor,
  createEntry,
  createPublished,
  eventPayload,
  expectError,
  expectStatus,
  isSuccess,
  loginActor,
  publicGet,
  readNumber,
  saveDraftOk,
  uniqueSlug,
} from './support'

// C04：兩人保存同一 version，較晚者收到 409 EDIT_CONFLICT（附伺服器最新草稿），不會無聲覆蓋

describe('C04：版本衝突', () => {
  let t: TestApp
  let first: Actor
  let second: Actor
  let supervisor: Actor

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
    first = await loginActor(t, 'ADMIN', '編輯者甲')
    second = await loginActor(t, 'ADMIN', '編輯者乙')
    supervisor = await loginActor(t, 'SUPERVISOR')
  })

  async function storedTitle(id: string): Promise<unknown> {
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id }, select: { draftPayload: true } })
    return readPath(row.draftPayload, 'title')
  }

  it('C04 依序：較晚以舊 version 儲存回 409，error.current 為伺服器最新草稿，資料未被覆蓋', async () => {
    const created = await createEntry(first.content, 'event', eventPayload({ title: '原始' }), uniqueSlug('c04'))
    const winner = await saveDraftOk(first.content, 'event', created.id, {
      expectedVersion: created.version,
      payload: eventPayload({ title: '甲的修改' }),
    })

    const late = await second.content.saveDraft('event', created.id, {
      expectedVersion: created.version,
      payload: eventPayload({ title: '乙的修改' }),
    })
    expectError(late, 409, 'EDIT_CONFLICT')
    expect(readPath(late.body, 'error', 'current', 'id')).toBe(created.id)
    expect(readPath(late.body, 'error', 'current', 'draftVersion')).toBe(winner)
    expect(readPath(late.body, 'error', 'current', 'draft', 'title')).toBe('甲的修改')
    expect(await storedTitle(created.id)).toBe('甲的修改')

    // 乙取得最新 version 後可重新儲存
    const retried = await second.content.saveDraft('event', created.id, {
      expectedVersion: winner,
      payload: eventPayload({ title: '乙重新套用' }),
    })
    expectStatus(retried, 200)
    expect(await storedTitle(created.id)).toBe('乙重新套用')
  })

  it('C04 併發：兩個 session 同時以同一 version 儲存，只有一個成功，另一個 409 且看到勝出者內容', async () => {
    for (let round = 0; round < 5; round += 1) {
      const created = await createEntry(first.content, 'event', eventPayload({ title: '原始' }), uniqueSlug('c04'))
      const titles = [`甲-${round}`, `乙-${round}`]
      const responses: Response[] = await Promise.all([
        first.content.saveDraft('event', created.id, { expectedVersion: created.version, payload: eventPayload({ title: titles[0] }) }),
        second.content.saveDraft('event', created.id, { expectedVersion: created.version, payload: eventPayload({ title: titles[1] }) }),
      ])
      const succeeded = responses.filter(isSuccess)
      const conflicted = responses.filter((response) => response.status === 409)
      expect(succeeded, responses.map((r) => `${r.status} ${JSON.stringify(r.body)}`).join('\n')).toHaveLength(1)
      expect(conflicted).toHaveLength(1)
      const [winnerResponse] = succeeded
      const [loserResponse] = conflicted
      expectError(loserResponse, 409, 'EDIT_CONFLICT')
      const winnerTitle = readPath(winnerResponse.body, 'data', 'draft', 'title')
      expect(titles).toContain(winnerTitle)
      expect(readPath(loserResponse.body, 'error', 'current', 'draft', 'title')).toBe(winnerTitle)
      expect(readPath(loserResponse.body, 'error', 'current', 'draftVersion')).toBe(readNumber(winnerResponse.body, 'data', 'draftVersion'))
      expect(await storedTitle(created.id)).toBe(winnerTitle)
      const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: created.id }, select: { draftVersion: true } })
      expect(row.draftVersion).toBe(readNumber(winnerResponse.body, 'data', 'draftVersion'))
    }
  })

  it('C04 主管以舊 version 發布回 409，不會發布別人剛存的草稿', async () => {
    const slug = uniqueSlug('c04')
    const published = await createPublished(supervisor.content, 'event', eventPayload({ title: '公開中' }), slug)
    await saveDraftOk(first.content, 'event', published.id, { expectedVersion: published.version, payload: eventPayload({ title: '未審草稿' }) })

    const stale = await supervisor.content.publish('event', published.id, published.version)
    expectError(stale, 409, 'EDIT_CONFLICT')
    expect(readPath(stale.body, 'error', 'current', 'draft', 'title')).toBe('未審草稿')
    const detail = await publicGet(t, `events/${slug}`)
    expect(readPath(detail.body, 'data', 'title')).toBe('公開中')
  })

  it('C04 送審、下架等操作同樣檢查 expectedVersion', async () => {
    const published = await createPublished(supervisor.content, 'event', eventPayload(), uniqueSlug('c04'))
    const newer = await saveDraftOk(first.content, 'event', published.id, { expectedVersion: published.version, payload: eventPayload({ title: '新草稿' }) })
    expect(newer).toBeGreaterThan(published.version)
    expectError(await first.content.submit('event', published.id, published.version), 409, 'EDIT_CONFLICT')
    expectError(
      await supervisor.content.unpublish('event', published.id, { expectedVersion: published.version, reason: '測試' }),
      409,
      'EDIT_CONFLICT',
    )
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: published.id }, select: { publishedRevisionId: true } })
    expect(row.publishedRevisionId).toBe(published.revisionId)
  })
})
