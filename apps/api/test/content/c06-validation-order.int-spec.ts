import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createTestApp, readPath, resetDatabase, type TestApp } from '../helpers'
import {
  type Actor,
  createEntry,
  createPublished,
  eventPayload,
  expectError,
  expectStatus,
  hasFieldError,
  type JsonObject,
  loginActor,
  publicGet,
  readArray,
  readNumber,
  saveDraftOk,
  servicePayload,
  uniqueSlug,
  versionOf,
} from './support'

// C06：發布排序不連帶發布未審文字；長文未知節點、不允許的 URL 與超限被拒；發布前缺漏檢查

function doc(...content: JsonObject[]): JsonObject {
  return { type: 'doc', content }
}

function paragraph(...content: JsonObject[]): JsonObject {
  return { type: 'paragraph', content }
}

function text(value: string, marks?: JsonObject[]): JsonObject {
  return marks === undefined ? { type: 'text', text: value } : { type: 'text', text: value, marks }
}

function link(href: string): JsonObject {
  return { type: 'link', attrs: { href } }
}

function nestedLists(levels: number): JsonObject {
  let node: JsonObject = paragraph(text('最內層'))
  for (let i = 0; i < levels; i += 1) {
    node = { type: 'bulletList', content: [{ type: 'listItem', content: [node] }] }
  }
  return doc(node)
}

describe('C06：長文驗證、發布前檢查與發布排序', () => {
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

  const rejectedDocs: Array<[string, JsonObject]> = [
    ['未知節點 iframe', doc({ type: 'iframe', attrs: { src: 'https://evil.example' } })],
    ['原始 HTML 節點', doc({ type: 'html', text: '<script>alert(1)</script>' })],
    ['未知 mark（underline）', doc(paragraph(text('字', [{ type: 'underline' }])))],
    ['未知 mark（textStyle 任意樣式）', doc(paragraph(text('字', [{ type: 'textStyle', attrs: { color: 'red' } }])))],
    ['javascript: 連結', doc(paragraph(text('點我', [link('javascript:alert(1)')])))],
    ['大寫 JavaScript: 連結', doc(paragraph(text('點我', [link('JavaScript:alert(1)')])))],
    ['data: 連結', doc(paragraph(text('點我', [link('data:text/html,<script>alert(1)</script>')])))],
    ['vbscript: 連結', doc(paragraph(text('點我', [link('vbscript:msgbox(1)')])))],
    ['協定相對 // 連結', doc(paragraph(text('點我', [link('//evil.example/x')])))],
    ['h1 標題', doc({ type: 'heading', attrs: { level: 1 }, content: [text('大標')] })],
    ['mediaImage 的 mediaId 不是 UUID', doc({ type: 'mediaImage', attrs: { mediaId: '../../etc/passwd', alt: '圖' } })],
    ['不是 doc 根節點', { type: 'paragraph', content: [text('字')] }],
    ['純文字超過 20000 字', doc(paragraph(text('字'.repeat(20_001))))],
    ['巢狀超過 12 層', nestedLists(10)],
    ['節點超過 5000 個', doc(paragraph(...Array.from({ length: 5_001 }, (): JsonObject => ({ type: 'hardBreak' }))))],
    [
      'JSON 超過 256 KiB',
      doc(
        ...Array.from({ length: 140 }, (_, index) =>
          paragraph(text(String(index % 10), [link(`https://example.com/${'a'.repeat(1_990)}`)])),
        ),
      ),
    ],
  ]

  for (const [label, description] of rejectedDocs) {
    it(`C06 長文拒絕：${label}`, async () => {
      const created = await createEntry(admin.content, 'event', eventPayload({ title: '驗證用' }), uniqueSlug('c06'))
      const response = await admin.content.saveDraft('event', created.id, {
        expectedVersion: created.version,
        payload: eventPayload({ title: '不該存入', description }),
      })
      expectError(response, 400, 'VALIDATION_ERROR')
      expect(hasFieldError(response.body, 'description')).toBe(true)
      const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: created.id }, select: { draftVersion: true, draftPayload: true } })
      expect(row.draftVersion).toBe(created.version)
      expect(readPath(row.draftPayload, 'title')).toBe('驗證用')
    })
  }

  it('C06 長文接受 allowlist 內容：h2/h3、粗斜體、清單、允許的連結；HTML 字樣只是文字', async () => {
    const description = doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('二級標題')] },
      { type: 'heading', attrs: { level: 3 }, content: [text('三級標題')] },
      paragraph(
        text('粗體', [{ type: 'bold' }]),
        text('斜體', [{ type: 'italic' }]),
        text('外部', [link('https://example.com/path')]),
        text('信箱', [link('mailto:temple@example.com')]),
        text('電話', [link('tel:+886965393245')]),
        text('站內', [link('/services')]),
        { type: 'hardBreak' },
        text('<script>alert(1)</script>'),
      ),
      { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('項目一'))] }] },
      { type: 'orderedList', content: [{ type: 'listItem', content: [paragraph(text('步驟一'))] }] },
    )
    const slug = uniqueSlug('c06')
    const created = await createEntry(supervisor.content, 'event', eventPayload(), slug)
    const saved = await saveDraftOk(supervisor.content, 'event', created.id, {
      expectedVersion: created.version,
      payload: eventPayload({ description }),
    })
    expectStatus(await supervisor.content.publish('event', created.id, saved), 200)
    const detail = await publicGet(t, `events/${slug}`)
    expectStatus(detail, 200)
    const serialized = JSON.stringify(readPath(detail.body, 'data', 'description'))
    // HTML 字樣保留為 text 節點的文字，沒有 html 類型節點
    expect(serialized).toContain('"text":"<script>alert(1)</script>"')
    expect(serialized).not.toContain('"type":"html"')
    expect(serialized).toContain('mailto:temple@example.com')
  })

  it('C06 payload 拒絕未宣告欄位、種類不符、不允許的行動連結', async () => {
    const created = await createEntry(admin.content, 'event', eventPayload(), uniqueSlug('c06'))
    const cases: JsonObject[] = [
      eventPayload({ rawHtml: '<iframe src="https://evil.example"></iframe>' }),
      { ...servicePayload() },
      eventPayload({ registrationLink: { label: '報名', href: 'javascript:alert(1)' } }),
      eventPayload({ registrationLink: { label: '報名', href: 'http://insecure.example' } }),
      eventPayload({ date: '2026-02-30' }),
      eventPayload({ startTime: '11:00', endTime: '10:00' }),
    ]
    for (const payload of cases) {
      const response = await admin.content.saveDraft('event', created.id, { expectedVersion: created.version, payload })
      expectError(response, 400, 'VALIDATION_ERROR')
    }
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: created.id }, select: { draftVersion: true } })
    expect(row.draftVersion).toBe(created.version)
  })

  it('C06 發布前缺漏回 422 PUBLISH_BLOCKED，fieldErrors 列出缺漏；未發布', async () => {
    const created = await admin.content.create('event', {
      slug: uniqueSlug('c06'),
      payload: eventPayload({ title: '', date: null, location: '', summary: '', description: null }),
    })
    expectStatus(created, 201)
    const id = String(readPath(created.body, 'data', 'id'))

    const check = await admin.content.publishCheck('event', id)
    expectStatus(check, 200)
    expect(readPath(check.body, 'data', 'ok')).toBe(false)
    expect(readArray(check.body, 'data', 'issues').length).toBeGreaterThanOrEqual(5)

    const response = await supervisor.content.publish('event', id, versionOf(created))
    expectError(response, 422, 'PUBLISH_BLOCKED')
    for (const field of ['title', 'date', 'location', 'summary', 'description']) {
      expect(hasFieldError(response.body, field), `缺少 ${field} 的 fieldError：${JSON.stringify(response.body)}`).toBe(true)
    }
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id }, select: { publishedRevisionId: true } })
    expect(row.publishedRevisionId).toBeNull()
    expect(await t.prisma.contentRevision.count({ where: { entryId: id, source: 'PUBLISH' } })).toBe(0)
  })

  it('C06 發布排序：已發布項目只套用新順序（不發布未審文字）；未發布項目只更新草稿順序；公開清單只含已發布項目', async () => {
    const a = await createPublished(supervisor.content, 'service', servicePayload({ name: '服務甲', sortOrder: 0 }), uniqueSlug('svc-a'))
    const b = await createPublished(supervisor.content, 'service', servicePayload({ name: '服務乙', sortOrder: 1 }), uniqueSlug('svc-b'))
    const c = await createEntry(supervisor.content, 'service', servicePayload({ name: '服務丙未發布', sortOrder: 2 }), uniqueSlug('svc-c'))

    // 甲有未審的文字修改
    const aDraft = await saveDraftOk(admin.content, 'service', a.id, {
      expectedVersion: a.version,
      payload: servicePayload({ name: '服務甲未審新名', tagline: '未審的新說明', sortOrder: 0 }),
    })

    const ordered = await supervisor.content.publishOrder('service', [
      { id: c.id, expectedVersion: c.version },
      { id: b.id, expectedVersion: b.version },
      { id: a.id, expectedVersion: aDraft },
    ])
    expectStatus(ordered, 200)
    expect(readPath(ordered.body, 'data', 'publishedCount')).toBe(2)
    expect(readPath(ordered.body, 'data', 'draftOnlyCount')).toBe(1)

    // 公開：只有已發布的乙、甲，依新順序；甲的公開名稱仍是舊名
    const services = await publicGet(t, 'services')
    expectStatus(services, 200)
    const names = readArray(services.body, 'data').map((item) => readPath(item, 'name'))
    expect(names).toEqual(['服務乙', '服務甲'])
    expect(JSON.stringify(services.body)).not.toContain('未審')
    expect(JSON.stringify(services.body)).not.toContain('服務丙未發布')

    // 甲的草稿保留未審修改，只更新順序；丙仍未發布
    const aDetail = await supervisor.content.detail('service', a.id)
    expect(readPath(aDetail.body, 'data', 'draft', 'name')).toBe('服務甲未審新名')
    expect(readPath(aDetail.body, 'data', 'draft', 'tagline')).toBe('未審的新說明')
    expect(readPath(aDetail.body, 'data', 'published', 'payload', 'name')).toBe('服務甲')
    const bDetail = await supervisor.content.detail('service', b.id)
    const aDraftOrder = readNumber(aDetail.body, 'data', 'draft', 'sortOrder')
    const bDraftOrder = readNumber(bDetail.body, 'data', 'draft', 'sortOrder')
    expect(bDraftOrder).toBeLessThan(aDraftOrder)
    expect(readNumber(aDetail.body, 'data', 'draftVersion')).toBeGreaterThan(aDraft)
    const cDetail = await supervisor.content.detail('service', c.id)
    expect(readPath(cDetail.body, 'data', 'published')).toBeNull()
    expect(readNumber(cDetail.body, 'data', 'draft', 'sortOrder')).toBeLessThan(bDraftOrder)

    // 丙首次發布後才加入公開清單
    expectStatus(await supervisor.content.publish('service', c.id, readNumber(cDetail.body, 'data', 'draftVersion')), 200)
    const after = await publicGet(t, 'services')
    expect(readArray(after.body, 'data').map((item) => readPath(item, 'name'))).toEqual(['服務丙未發布', '服務乙', '服務甲'])
  })

  it('C06 發布排序檢查每一項的 expectedVersion，任一不符則整批不套用', async () => {
    const a = await createPublished(supervisor.content, 'service', servicePayload({ name: '甲', sortOrder: 0 }), uniqueSlug('svc'))
    const b = await createPublished(supervisor.content, 'service', servicePayload({ name: '乙', sortOrder: 1 }), uniqueSlug('svc'))
    const response = await supervisor.content.publishOrder('service', [
      { id: b.id, expectedVersion: b.version },
      { id: a.id, expectedVersion: a.version - 1 },
    ])
    expectError(response, 409, 'EDIT_CONFLICT')
    const services = await publicGet(t, 'services')
    expect(readArray(services.body, 'data').map((item) => readPath(item, 'name'))).toEqual(['甲', '乙'])
    const row = await t.prisma.contentEntry.findUniqueOrThrow({ where: { id: b.id }, select: { draftVersion: true, publishedRevisionId: true } })
    expect(row).toEqual({ draftVersion: b.version, publishedRevisionId: b.revisionId })
  })
})
