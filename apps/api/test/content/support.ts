import { spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Response } from 'supertest'
import type TestAgent from 'supertest/lib/agent'
import { expect } from 'vitest'
import { addDays, taipeiToday } from '../../src/common/time/taipei-time'
import { findRepoRoot } from '../../src/config/repo-root'
import type { PrismaService } from '../../src/database/prisma.service'
import type { MediaStatus } from '../../src/generated/prisma/enums'
import { CSRF_HEADER } from '../../src/modules/auth/auth.constants'
import {
  createAdminUser,
  type CreatedAdminUser,
  getCsrf,
  loginAs,
  readPath,
  readString,
  type TestApp,
} from '../helpers'

// 內容模組整合測試的共用工具：API 呼叫、完整 payload、媒體與預約測試資料、seed 執行

export type Json = string | number | boolean | null | Json[] | JsonObject
export interface JsonObject {
  [key: string]: Json
}

export const API = '/api/v1'
export const ADMIN_CONTENT = `${API}/admin/content`

// 網址上的 kind 值
export type KindParam = 'event' | 'service' | 'deity' | 'priest' | 'home' | 'temple' | 'site-settings'

export const SINGLETON_KEY = { HOME: 'home', TEMPLE: 'temple', SITE_SETTINGS: 'site-settings' } as const
export type SingletonKind = keyof typeof SINGLETON_KEY

const KIND_PARAM_OF_SINGLETON: Readonly<Record<SingletonKind, KindParam>> = {
  HOME: 'home',
  TEMPLE: 'temple',
  SITE_SETTINGS: 'site-settings',
}

// ---------- 回應讀取 ----------

export function readNumber(value: unknown, ...keys: string[]): number {
  const result = readPath(value, ...keys)
  if (typeof result !== 'number') {
    throw new Error(`預期 ${keys.join('.')} 為數字，實際為：${JSON.stringify(result)}`)
  }
  return result
}

export function readArray(value: unknown, ...keys: string[]): unknown[] {
  const result = readPath(value, ...keys)
  if (!Array.isArray(result)) {
    throw new Error(`預期 ${keys.join('.')} 為陣列，實際為：${JSON.stringify(result)}`)
  }
  return result
}

// 斷言狀態碼；失敗時附上回應內容方便判斷
export function expectStatus(response: Response, status: number): void {
  expect(response.status, JSON.stringify(response.body)).toBe(status)
}

export function expectError(response: Response, status: number, code: string): void {
  expectStatus(response, status)
  expect(readPath(response.body, 'error', 'code'), JSON.stringify(response.body)).toBe(code)
}

// 錯誤回應 fieldErrors 攤平成路徑（巢狀以 . 連接），例如 ['payload.description', 'slug']
export function fieldErrorPaths(body: unknown): string[] {
  const paths: string[] = []
  const walk = (node: unknown, prefix: string): void => {
    if (typeof node !== 'object' || node === null || Array.isArray(node)) return
    for (const [key, value] of Object.entries(node)) {
      const path = prefix === '' ? key : `${prefix}.${key}`
      if (Array.isArray(value)) paths.push(path)
      else walk(value, path)
    }
  }
  walk(readPath(body, 'error', 'fieldErrors'), '')
  return paths
}

// 是否有 fieldErrors 路徑以 field 結尾（不論是否包在 payload 底下）
export function hasFieldError(body: unknown, field: string): boolean {
  return fieldErrorPaths(body).some((path) => path === field || path.endsWith(`.${field}`) || path.startsWith(`${field}.`) || path.includes(`.${field}.`))
}

export function isSuccess(response: Response): boolean {
  return response.status >= 200 && response.status < 300
}

export function versionOf(response: Response): number {
  return readNumber(response.body, 'data', 'draftVersion')
}

export function idOf(response: Response): string {
  return readString(response.body, 'data', 'id')
}

export function uniqueSlug(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`
}

// ---------- 帳號 ----------

export interface Actor {
  user: CreatedAdminUser
  agent: TestAgent
  csrfToken: string
  content: ContentClient
}

export async function loginActor(t: TestApp, role: 'ADMIN' | 'SUPERVISOR', displayName?: string): Promise<Actor> {
  const user = await createAdminUser(t.prisma, { role, displayName: displayName ?? (role === 'SUPERVISOR' ? '測試主管' : '測試管理員') })
  const { agent, csrfToken } = await loginAs(t, user)
  return { user, agent, csrfToken, content: new ContentClient(agent) }
}

// 未登入、但已有 CSRF token 與同源 Origin 的 agent（排除 CSRF 因素，只測登入要求）
export async function guestAgent(t: TestApp): Promise<TestAgent> {
  const { agent, csrfToken } = await getCsrf(t)
  agent.set('Origin', t.config.http.appOrigin).set(CSRF_HEADER, csrfToken)
  return agent
}

// ---------- 後台內容 API ----------

export interface SaveDraftBody {
  expectedVersion: number
  payload: JsonObject
  slug?: string
  checkpoint?: boolean
}

export interface UnpublishBody {
  expectedVersion: number
  reason: string
  confirmedActiveAppointments?: number
}

export interface ArchiveBody {
  expectedVersion: number
  reason?: string
  confirmedActiveAppointments?: number
}

export class ContentClient {
  constructor(readonly agent: TestAgent) {}

  list(kind: KindParam, query: Record<string, string> = {}) {
    return this.agent.get(`${ADMIN_CONTENT}/${kind}`).query(query)
  }

  create(kind: KindParam, body: JsonObject = {}) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}`).send(body)
  }

  detail(kind: KindParam, id: string) {
    return this.agent.get(`${ADMIN_CONTENT}/${kind}/${id}`)
  }

  saveDraft(kind: KindParam, id: string, body: SaveDraftBody) {
    return this.agent.put(`${ADMIN_CONTENT}/${kind}/${id}/draft`).send(body)
  }

  submit(kind: KindParam, id: string, expectedVersion: number) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}/${id}/submit`).send({ expectedVersion })
  }

  publishCheck(kind: KindParam, id: string) {
    return this.agent.get(`${ADMIN_CONTENT}/${kind}/${id}/publish-check`)
  }

  publish(kind: KindParam, id: string, expectedVersion: number) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}/${id}/publish`).send({ expectedVersion })
  }

  unpublish(kind: KindParam, id: string, body: UnpublishBody) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}/${id}/unpublish`).send(body)
  }

  archive(kind: KindParam, id: string, body: ArchiveBody) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}/${id}/archive`).send(body)
  }

  unarchive(kind: KindParam, id: string, expectedVersion: number) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}/${id}/unarchive`).send({ expectedVersion })
  }

  duplicate(kind: KindParam, id: string) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}/${id}/duplicate`).send({})
  }

  // 永久刪除（限從未發布）；expectedVersion 放在 query
  remove(kind: KindParam, id: string, expectedVersion: number) {
    return this.agent.delete(`${ADMIN_CONTENT}/${kind}/${id}`).query({ expectedVersion: String(expectedVersion) })
  }

  impact(kind: KindParam, id: string) {
    return this.agent.get(`${ADMIN_CONTENT}/${kind}/${id}/impact`)
  }

  revisions(kind: KindParam, id: string) {
    return this.agent.get(`${ADMIN_CONTENT}/${kind}/${id}/revisions`).query({ pageSize: '100' })
  }

  revision(kind: KindParam, id: string, revisionId: string) {
    return this.agent.get(`${ADMIN_CONTENT}/${kind}/${id}/revisions/${revisionId}`)
  }

  restore(kind: KindParam, id: string, expectedVersion: number, revisionId: string) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}/${id}/restore`).send({ expectedVersion, revisionId })
  }

  preview(kind: KindParam, id: string, revisionId?: string) {
    const request = this.agent.get(`${ADMIN_CONTENT}/${kind}/${id}/preview`)
    return revisionId === undefined ? request : request.query({ revisionId })
  }

  publishOrder(kind: KindParam, items: Array<{ id: string; expectedVersion: number }>) {
    return this.agent.post(`${ADMIN_CONTENT}/${kind}/publish-order`).send({ items })
  }

  // 目前的 draftVersion
  async version(kind: KindParam, id: string): Promise<number> {
    const response = await this.detail(kind, id)
    expectStatus(response, 200)
    return versionOf(response)
  }
}

export interface CreatedEntry {
  id: string
  version: number
}

// 建立多筆內容（草稿、未發布）
export async function createEntry(client: ContentClient, kind: KindParam, payload: JsonObject, slug?: string): Promise<CreatedEntry> {
  const body: JsonObject = slug === undefined ? { payload } : { slug, payload }
  const response = await client.create(kind, body)
  expectStatus(response, 201)
  return { id: idOf(response), version: versionOf(response) }
}

export interface PublishedEntry extends CreatedEntry {
  revisionId: string
  revisionNo: number
}

// 主管發布目前草稿；回傳發布後的 draftVersion 與公開版本
export async function publishEntry(client: ContentClient, kind: KindParam, id: string, expectedVersion: number): Promise<PublishedEntry> {
  const response = await client.publish(kind, id, expectedVersion)
  expectStatus(response, 200)
  return {
    id,
    version: readNumber(response.body, 'data', 'entry', 'draftVersion'),
    revisionId: readString(response.body, 'data', 'entry', 'published', 'revisionId'),
    revisionNo: readNumber(response.body, 'data', 'revisionNo'),
  }
}

// 建立並發布（主管）
export async function createPublished(client: ContentClient, kind: KindParam, payload: JsonObject, slug?: string): Promise<PublishedEntry> {
  const created = await createEntry(client, kind, payload, slug)
  return publishEntry(client, kind, created.id, created.version)
}

// 儲存草稿並回傳新的 draftVersion
export async function saveDraftOk(client: ContentClient, kind: KindParam, id: string, body: SaveDraftBody): Promise<number> {
  const response = await client.saveDraft(kind, id, body)
  expectStatus(response, 200)
  return versionOf(response)
}

// 單筆內容（HOME／TEMPLE／SITE_SETTINGS）不能經 API 新增；以測試資料直接建立未發布的草稿列
export async function insertSingleton(prisma: PrismaService, kind: SingletonKind, payload: JsonObject): Promise<string> {
  const entry = await prisma.contentEntry.create({
    data: { kind, key: SINGLETON_KEY[kind], draftPayload: payload },
    select: { id: true },
  })
  return entry.id
}

export interface PublishedSingletons {
  home: PublishedEntry
  temple: PublishedEntry
  settings: PublishedEntry
}

// 建立並由主管發布三筆單筆內容，讓 /public/site 可用
export async function publishSingletons(
  t: TestApp,
  client: ContentClient,
  overrides: { home?: JsonObject; temple?: JsonObject; settings?: JsonObject } = {},
): Promise<PublishedSingletons> {
  const homeId = await insertSingleton(t.prisma, 'HOME', homePayload(overrides.home))
  const templeId = await insertSingleton(t.prisma, 'TEMPLE', templePayload(overrides.temple))
  const settingsId = await insertSingleton(t.prisma, 'SITE_SETTINGS', siteSettingsPayload(overrides.settings))
  const publishSingleton = async (kind: SingletonKind, id: string): Promise<PublishedEntry> => {
    const param = KIND_PARAM_OF_SINGLETON[kind]
    return publishEntry(client, param, id, await client.version(param, id))
  }
  return {
    home: await publishSingleton('HOME', homeId),
    temple: await publishSingleton('TEMPLE', templeId),
    settings: await publishSingleton('SITE_SETTINGS', settingsId),
  }
}

// ---------- 完整、可發布的 payload ----------

export function richDoc(...paragraphs: string[]): JsonObject {
  return {
    type: 'doc',
    content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  }
}

export function emptySeo(): JsonObject {
  return { title: '', description: '', ogImage: null }
}

export function imageRef(mediaId: string, alt = '測試圖片'): JsonObject {
  return { mediaId, alt, focalX: 0.5, focalY: 0.5 }
}

export const HOME_SECTIONS = ['hero', 'intro', 'services', 'events', 'priest', 'contact'] as const

export function homePayload(overrides: JsonObject = {}): JsonObject {
  return {
    kind: 'HOME',
    heroImage: null,
    tagline: '以道為本，濟世利人',
    lead: '台北正一道派道壇',
    intro: richDoc('本宮簡介'),
    primaryCta: null,
    interiorImage: null,
    sections: HOME_SECTIONS.map((type) => ({ type, visible: true })),
    featuredServiceIds: [],
    featuredPriestIds: [],
    seo: emptySeo(),
    ...overrides,
  }
}

export function templePayload(overrides: JsonObject = {}): JsonObject {
  return {
    kind: 'TEMPLE',
    name: '南天宮道士壇・禾光道室',
    shortName: '南天宮',
    subName: '道士壇・禾光道室',
    lineage: '台北正一道派',
    principles: ['仁', '義', '禮', '智', '信'],
    history: richDoc('沿革'),
    image: null,
    mainDeityId: null,
    seo: emptySeo(),
    ...overrides,
  }
}

export function siteSettingsPayload(overrides: JsonObject = {}): JsonObject {
  return {
    kind: 'SITE_SETTINGS',
    phoneDisplay: '0965-393-245',
    phoneTel: '+886965393245',
    lineUrl: 'https://lin.ee/4RnJgLD',
    instagramAccounts: [],
    facebookAccounts: [],
    address: { line1: '台北市文山區', line2: '景福街162號', floor: '2樓' },
    mapQuery: '台北市文山區景福街162號',
    mrt: '捷運景美站3號出口，步行約10分鐘',
    parking: '',
    openingHours: '',
    seo: { siteTitle: '南天宮', description: '南天宮道士壇・禾光道室', ogImage: null },
    privacyNotice: null,
    bookingNotice: '送出後由宮方確認',
    bookingWindow: { startOffsetDays: 1, days: 30 },
    headerTheme: { preset: 'PAPER', customColor: '' },
    ...overrides,
  }
}

export function servicePayload(overrides: JsonObject = {}): JsonObject {
  return {
    kind: 'SERVICE',
    name: '補運祭改',
    mark: '運',
    tagline: '祈求補運、化解不順。',
    intro: richDoc('服務介紹'),
    suitableFor: ['近期運勢不順'],
    preparation: ['生辰八字'],
    duration: '約一小時',
    fee: '請洽詢',
    image: null,
    sortOrder: 0,
    seo: emptySeo(),
    ...overrides,
  }
}

export function eventPayload(overrides: JsonObject = {}): JsonObject {
  return {
    kind: 'EVENT',
    title: '新春祈福法會',
    date: addDays(taipeiToday(), 10),
    startTime: '09:00',
    endTime: '11:00',
    location: '本宮',
    summary: '新春祈福',
    description: richDoc('活動說明'),
    registration: '',
    registrationLink: null,
    cover: null,
    isDemo: false,
    sortOrder: 0,
    seo: emptySeo(),
    ...overrides,
  }
}

export function deityPayload(overrides: JsonObject = {}): JsonObject {
  return {
    kind: 'DEITY',
    name: '清水祖師',
    category: 'COMPANION',
    description: null,
    image: null,
    statueCount: null,
    ancestralTemple: '',
    sortOrder: 0,
    ...overrides,
  }
}

export function priestPayload(overrides: JsonObject = {}): JsonObject {
  return {
    kind: 'PRIEST',
    name: '陳聖禾',
    daoName: '羅迺',
    lineage: '台北正一道派',
    bio: richDoc('經歷'),
    image: null,
    sortOrder: 0,
    ...overrides,
  }
}

// ---------- 公開 API ----------

export function publicGet(t: TestApp, path: string) {
  return t.http().get(`${API}/public/${path}`)
}

// 公開回應的完整文字（檢查草稿文字沒有外洩）
export function bodyText(response: Response): string {
  return JSON.stringify(response.body)
}

// ---------- 媒體測試資料 ----------

export interface CreateMediaOptions {
  status?: MediaStatus
  // 寫出衍生圖實體檔（測 /media/:id/:variant 時需要）
  files?: boolean
}

export const TEST_VARIANTS = [
  { variant: 'w400', width: 400, height: 300 },
  { variant: 'w960', width: 960, height: 720 },
] as const

// 直接建立媒體資料列；READY 時附 w400、w960 衍生圖
export async function createMedia(t: TestApp, options: CreateMediaOptions = {}): Promise<string> {
  const status = options.status ?? 'READY'
  const token = randomUUID()
  const media = await t.prisma.mediaAsset.create({
    data: {
      originalFilename: `content-test-${token}.jpg`,
      storageKey: `originals/content-test/${token}.jpg`,
      mime: 'image/jpeg',
      bytes: 1024,
      width: status === 'READY' ? 1600 : null,
      height: status === 'READY' ? 1200 : null,
      sha256: randomBytes(32).toString('hex'),
      title: '內容測試圖片',
      defaultAlt: '預設替代文字',
      status,
    },
    select: { id: true },
  })
  if (status === 'READY') {
    for (const spec of TEST_VARIANTS) {
      const storageKey = `variants/content-test/${media.id}/${spec.variant}.webp`
      await t.prisma.mediaVariant.create({
        data: { mediaId: media.id, variant: spec.variant, storageKey, width: spec.width, height: spec.height, mime: 'image/webp', bytes: 16 },
      })
      if (options.files === true) {
        const path = join(t.config.storage.mediaRoot, ...storageKey.split('/'))
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, Buffer.from('RIFF0000WEBPtest'))
      }
    }
  }
  return media.id
}

export function trashMedia(agent: TestAgent, mediaId: string) {
  return agent.post(`${API}/admin/media/${mediaId}/trash`).send({})
}

export function mediaFile(agent: TestAgent, mediaId: string, variant = 'w400') {
  return agent.get(`/media/${mediaId}/${variant}`)
}

// ---------- 預約測試資料 ----------

export async function bookingServiceOf(prisma: PrismaService, contentEntryId: string): Promise<{ id: string; code: string; bookingEnabled: boolean }> {
  return prisma.bookingService.findUniqueOrThrow({
    where: { contentEntryId },
    select: { id: true, code: true, bookingEnabled: true },
  })
}

// 開啟預約（測試資料直接設定；預約政策 API 屬 booking 模組）
export async function enableBooking(prisma: PrismaService, contentEntryId: string): Promise<string> {
  const service = await prisma.bookingService.update({
    where: { contentEntryId },
    data: { bookingEnabled: true },
    select: { id: true },
  })
  return service.id
}

let slotSequence = 0

// 台北時間 daysAhead 天後的一小時時段；每次呼叫往後錯開避免重疊
export async function createSlot(prisma: PrismaService, serviceIds: string[], options: { daysAhead?: number; capacity?: number } = {}): Promise<string> {
  slotSequence += 1
  const date = addDays(taipeiToday(), options.daysAhead ?? 3)
  const startsAt = new Date(`${date}T00:00:00+08:00`)
  startsAt.setTime(startsAt.getTime() + (8 * 60 + (slotSequence % 600)) * 60_000)
  const endsAt = new Date(startsAt.getTime() + 60_000)
  const slot = await prisma.appointmentSlot.create({
    data: {
      startsAt,
      endsAt,
      capacity: options.capacity ?? 5,
      isOpen: true,
      slotServices: { create: serviceIds.map((serviceId) => ({ serviceId })) },
    },
    select: { id: true },
  })
  return slot.id
}

// 民眾經公開 API 申請預約
export function bookAppointment(t: TestApp, serviceId: string, slotId: string) {
  return t
    .http()
    .post(`${API}/appointments`)
    .set('Origin', t.config.http.appOrigin)
    .set('Idempotency-Key', randomUUID())
    .send({ serviceId, slotId, participantName: '王小明', phone: '0912-345-678' })
}

// ---------- 稽核 ----------

export const CONTENT_AUDIT_TYPES = ['content_entry', 'content_revision']

export async function contentAudits(prisma: PrismaService) {
  return prisma.auditLog.findMany({
    where: { resourceType: { in: CONTENT_AUDIT_TYPES } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
}

// ---------- seed ----------

// 以子程序執行 npm run db:seed 的腳本（連到目前的測試資料庫）
export function runSeed(): { stdout: string; stderr: string } {
  const databaseUrl = process.env.DATABASE_URL
  if (databaseUrl === undefined || !new URL(databaseUrl).pathname.includes('test')) {
    throw new Error('拒絕對非測試資料庫執行 seed')
  }
  const apiDir = join(findRepoRoot(), 'apps', 'api')
  const result = spawnSync(process.execPath, ['-r', '@swc-node/register', 'prisma/seed.ts'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
    timeout: 180_000,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`db:seed 失敗（exit ${String(result.status)}）：\n${result.stdout}\n${result.stderr}`)
  }
  return { stdout: result.stdout, stderr: result.stderr }
}

