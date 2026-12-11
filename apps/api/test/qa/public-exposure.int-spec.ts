import { randomUUID } from 'node:crypto'
import type { Response } from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runDemoSeed } from '../../prisma/seed-data/demo-seed'
import { AuditService } from '../../src/modules/audit/audit.service'
import {
  API,
  createMedia,
  createPublished,
  createSlot,
  enableBooking,
  imageRef,
  type JsonObject,
  loginActor,
  publicGet,
  readArray,
  saveDraftOk,
  servicePayload,
  uniqueSlug,
} from '../content/support'
import { createTestApp, readPath, readString, resetDatabase, type TestApp } from '../helpers'

// 跨模組：所有匿名公開 API（官網內容、時段、預約回執、健康檢查）不帶出內部欄位、草稿、個資或儲存細節（B06、C01、T01、M05 的公開面）

// 公開回應中不應出現的鍵（任何層級）
const FORBIDDEN_KEYS = new Set([
  'draftPayload',
  'draftVersion',
  'draft',
  'version',
  'hasUnpublishedChanges',
  'internalNote',
  'reviewRequestedVersion',
  'reviewRequestedById',
  'reviewRequestedAt',
  'createdById',
  'updatedById',
  'publishedRevisionId',
  'revisionId',
  'revisionNo',
  'archivedAt',
  'trashedAt',
  'capacity',
  'activeCount',
  'appointmentCount',
  'participantName',
  'phoneNormalized',
  'lineId',
  'note',
  'email',
  'emailNormalized',
  'passwordHash',
  'authVersion',
  'storageKey',
  'sha256',
  'originalFilename',
  'requestHash',
  'idempotencyKey',
  'createReceipt',
  'code',
])

function collectKeys(value: unknown, path: string, found: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectKeys(item, `${path}[${index}]`, found))
    return
  }
  if (typeof value !== 'object' || value === null) return
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) found.push(`${path}.${key}`)
    collectKeys(child, `${path}.${key}`, found)
  }
}

// API 回應來自 JSON，物件即為 JsonObject
function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

describe('QA：公開 API 不洩漏內部欄位', () => {
  let t: TestApp

  beforeAll(async () => {
    t = await createTestApp()
  })

  afterAll(async () => {
    await t.close()
  })

  beforeEach(async () => {
    await resetDatabase(t.prisma)
  })

  it('官網內容、時段、預約回執與健康檢查：沒有內部鍵、草稿、個資、內部備註或儲存細節；回應 no-store', async () => {
    await runDemoSeed({ prisma: t.prisma, audit: t.app.get(AuditService) })
    const supervisor = await loginActor(t, 'SUPERVISOR')

    // 有圖片的公開服務：媒體的原檔名、storage key、SHA-256 不應外流
    const mediaId = await createMedia(t, { files: true })
    const media = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: mediaId } })
    const variants = await t.prisma.mediaVariant.findMany({ where: { mediaId } })
    const slug = uniqueSlug('svc')
    const service = await createPublished(
      supervisor.content,
      'service',
      servicePayload({ name: '外洩檢查服務', image: imageRef(mediaId, '服務照片') }),
      slug,
    )
    const serviceId = await enableBooking(t.prisma, service.id)
    const slotId = await createSlot(t.prisma, [serviceId], { daysAhead: 3 })
    await t.prisma.appointmentSlot.update({ where: { id: slotId }, data: { internalNote: '時段內部備註QA' } })

    // 已發布內容的草稿改動（未發布）
    const draftSecret = '草稿限定文字QA'
    await saveDraftOk(supervisor.content, 'service', service.id, {
      expectedVersion: service.version,
      payload: servicePayload({ name: draftSecret, tagline: draftSecret, image: imageRef(mediaId, '服務照片') }),
    })
    const event = await t.prisma.contentEntry.findFirstOrThrow({ where: { kind: 'EVENT', publishedRevisionId: { not: null } } })
    const eventDetail = await supervisor.content.detail('event', event.id).expect(200)
    const eventDraft = readPath(eventDetail.body, 'data', 'draft')
    if (!isJsonObject(eventDraft)) throw new Error('活動草稿格式不符')
    await saveDraftOk(supervisor.content, 'event', event.id, {
      expectedVersion: event.draftVersion,
      payload: { ...eventDraft, summary: draftSecret },
    })

    // 民眾申請（含個資），宮方寫內部備註
    const application = { serviceId, slotId, participantName: '外洩檢查人', phone: '0911-222-333', lineId: 'leak-line-id-qa', note: '民眾備註QA' }
    const key = randomUUID()
    const receipt = await t
      .http()
      .post(`${API}/appointments`)
      .set('Origin', t.config.http.appOrigin)
      .set('Idempotency-Key', key)
      .send(application)
      .expect(201)
    const appointment = await t.prisma.appointment.findUniqueOrThrow({ where: { reference: readString(receipt.body, 'data', 'reference') } })
    await supervisor.agent
      .patch(`${API}/admin/appointments/${appointment.id}/notes`)
      .send({ expectedVersion: 1, internalNote: '預約內部備註QA' })
      .expect(200)
    const replay = await t
      .http()
      .post(`${API}/appointments`)
      .set('Origin', t.config.http.appOrigin)
      .set('Idempotency-Key', key)
      .send(application)
      .expect(201)

    // 收集所有匿名公開回應
    const responses: Array<[string, Response]> = [
      ['POST /appointments', receipt],
      ['POST /appointments（重送）', replay],
    ]
    const get = async (label: string, request: Promise<Response>): Promise<Response> => {
      const response = await request
      expect(response.status, label).toBe(200)
      responses.push([label, response])
      return response
    }
    await get('site', publicGet(t, 'site'))
    await get('deities', publicGet(t, 'deities'))
    await get('priests', publicGet(t, 'priests'))
    const services = await get('services', publicGet(t, 'services'))
    for (const item of readArray(services.body, 'data')) {
      const itemSlug = readString(item, 'slug')
      await get(`services/${itemSlug}`, publicGet(t, `services/${itemSlug}`))
      if (readPath(item, 'booking', 'enabled') === true) {
        const id = readString(item, 'booking', 'serviceId')
        await get(`slots?serviceId=${id}`, t.http().get(`${API}/slots`).query({ serviceId: id }))
      }
    }
    expect(readArray(services.body, 'data').map((item) => readPath(item, 'slug'))).toContain(slug)
    const events = await get('events', publicGet(t, 'events'))
    const eventItems = [...readArray(events.body, 'data', 'upcoming'), ...readArray(events.body, 'data', 'past')]
    expect(eventItems.length).toBeGreaterThan(0)
    for (const item of eventItems) {
      const itemSlug = readString(item, 'slug')
      await get(`events/${itemSlug}`, publicGet(t, `events/${itemSlug}`))
    }
    await get('health/ready', t.http().get(`${API}/health/ready`))

    const forbiddenValues = [
      supervisor.user.email,
      draftSecret,
      '外洩檢查人',
      '0911222333',
      '0911-222-333',
      'leak-line-id-qa',
      '民眾備註QA',
      '預約內部備註QA',
      '時段內部備註QA',
      media.storageKey,
      media.sha256,
      media.originalFilename,
      ...variants.map((variant) => variant.storageKey),
      'postgresql://',
    ]
    for (const [label, response] of responses) {
      expect(response.headers['cache-control'], label).toBe('no-store')
      const keys: string[] = []
      collectKeys(response.body, label, keys)
      expect(keys, `${label} 含內部欄位`).toEqual([])
      const text = JSON.stringify(response.body)
      for (const value of forbiddenValues) expect(text, `${label} 含「${value}」`).not.toContain(value)
    }

    // 公開圖片只給衍生圖網址；匿名取得原檔被拒，衍生圖可讀
    const detail = responses.find(([label]) => label === `services/${slug}`)?.[1]
    const image = readPath(detail?.body, 'data', 'image')
    expect(Object.keys(Object(image)).sort()).toEqual(['alt', 'focalX', 'focalY', 'height', 'mediaId', 'src', 'srcSet', 'width', 'zoom'])
    expect(String(readPath(image, 'src'))).toMatch(new RegExp(`^/media/${mediaId}/w\\d+`))
    expect((await t.http().get(`/media/${mediaId}/original`)).status).toBeGreaterThanOrEqual(400)
    await t.http().get(`/media/${mediaId}/w400`).expect(200)
  })
})
