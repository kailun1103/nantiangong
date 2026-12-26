import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'
import type { FieldErrors } from '../../../common/errors/app-error'
import { toFieldErrors } from '../../../common/validation/validation'
import type { ContentKind } from '../../../generated/prisma/enums'
import { DEFAULT_BOOKING_WINDOW, DEFAULT_HEADER_THEME } from '../content-limits'
import {
  type ContentPayload,
  DeityPayloadDto,
  EventPayloadDto,
  HOME_SECTION_TYPES,
  HomePayloadDto,
  PriestPayloadDto,
  ServicePayloadDto,
  SiteSettingsPayloadDto,
  TemplePayloadDto,
} from '../dto/payloads.dto'
import { type RichTextDoc, validateRichText } from './rich-text'

export type JsonRecord = Record<string, unknown>

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export type PayloadValidationResult = { ok: true; payload: ContentPayload } | { ok: false; fieldErrors: FieldErrors }

// 各 kind 的長文欄位（驗證後換成正規化的 doc）
const RICH_TEXT_FIELDS: Readonly<Record<ContentKind, readonly string[]>> = {
  HOME: ['intro'],
  TEMPLE: ['history'],
  SITE_SETTINGS: ['privacyNotice'],
  SERVICE: ['intro'],
  EVENT: ['description'],
  DEITY: ['description'],
  PRIEST: ['bio'],
}

export function richTextFieldsOf(kind: ContentKind): readonly string[] {
  return RICH_TEXT_FIELDS[kind]
}

function emptySeo(): JsonRecord {
  return { title: '', description: '', ogImage: null }
}

// 新內容的預設 payload（草稿可不完整）
export function defaultPayload(kind: ContentKind): JsonRecord {
  switch (kind) {
    case 'HOME':
      return {
        kind,
        heroImage: null,
        tagline: '',
        lead: '',
        intro: null,
        primaryCta: null,
        interiorImage: null,
        sections: HOME_SECTION_TYPES.map((type) => ({ type, visible: true })),
        featuredServiceIds: [],
        featuredPriestIds: [],
        seo: emptySeo(),
      }
    case 'TEMPLE':
      return {
        kind,
        name: '',
        shortName: '',
        subName: '',
        lineage: '',
        principles: [],
        history: null,
        image: null,
        mainDeityId: null,
        seo: emptySeo(),
      }
    case 'SITE_SETTINGS':
      return {
        kind,
        phoneDisplay: '',
        phoneTel: '',
        lineUrl: '',
        instagramAccounts: [],
        facebookAccounts: [],
        address: { line1: '', line2: '', floor: '' },
        mapQuery: '',
        mrt: '',
        parking: '',
        openingHours: '',
        seo: { siteTitle: '', description: '', ogImage: null },
        privacyNotice: null,
        bookingNotice: '',
        bookingWindow: { ...DEFAULT_BOOKING_WINDOW },
        headerTheme: { ...DEFAULT_HEADER_THEME },
        servicesBanner: { image: null, text: '' },
      }
    case 'SERVICE':
      return {
        kind,
        name: '',
        mark: '',
        tagline: '',
        intro: null,
        schedule: null,
        offerings: null,
        suitableFor: [],
        preparation: [],
        duration: '',
        fee: '',
        image: null,
        sortOrder: 0,
        seo: emptySeo(),
      }
    case 'EVENT':
      return {
        kind,
        title: '',
        date: null,
        startTime: null,
        endTime: null,
        location: '',
        summary: '',
        description: null,
        registration: '',
        registrationLink: null,
        cover: null,
        isDemo: false,
        sortOrder: 0,
        seo: emptySeo(),
      }
    case 'DEITY':
      return {
        kind,
        name: '',
        category: 'COMPANION',
        description: null,
        image: null,
        statueCount: null,
        ancestralTemple: '',
        sortOrder: 0,
      }
    case 'PRIEST':
      return { kind, name: '', daoName: '', lineage: '', bio: null, image: null, sortOrder: 0 }
  }
}

function instantiate(kind: ContentKind, value: JsonRecord): ContentPayload {
  switch (kind) {
    case 'HOME':
      return plainToInstance(HomePayloadDto, value)
    case 'TEMPLE':
      return plainToInstance(TemplePayloadDto, value)
    case 'SITE_SETTINGS':
      // instagramAccounts、facebookAccounts、headerTheme、servicesBanner 是後來加的欄位：之前保存的版本沒有它們，
      // 視為沒有帳號、頂端列維持米白、服務項目頁沒有橫幅
      return plainToInstance(SiteSettingsPayloadDto, {
        ...value,
        instagramAccounts: value.instagramAccounts === undefined ? [] : value.instagramAccounts,
        facebookAccounts: value.facebookAccounts === undefined ? [] : value.facebookAccounts,
        headerTheme: value.headerTheme === undefined ? { ...DEFAULT_HEADER_THEME } : value.headerTheme,
        servicesBanner: value.servicesBanner === undefined ? { image: null, text: '' } : value.servicesBanner,
      })
    case 'SERVICE':
      // schedule 與 offerings 是後來加的欄位：之前保存的版本沒有它們，視為沒有
      return plainToInstance(ServicePayloadDto, {
        ...value,
        schedule: value.schedule === undefined ? null : value.schedule,
        offerings: value.offerings === undefined ? null : value.offerings,
      })
    case 'EVENT':
      return plainToInstance(EventPayloadDto, value)
    case 'DEITY':
      return plainToInstance(DeityPayloadDto, value)
    case 'PRIEST':
      return plainToInstance(PriestPayloadDto, value)
  }
}

// 以 unknown 驗證草稿 payload：型別、長度、日期、連結、長文 allowlist 與跨欄位規則。
// 成功時回傳只含宣告欄位的 JSON 物件（長文已正規化）
export function validatePayload(kind: ContentKind, value: unknown): PayloadValidationResult {
  if (!isRecord(value)) return { ok: false, fieldErrors: { kind: ['內容格式不正確'] } }
  if (value.kind !== kind) return { ok: false, fieldErrors: { kind: [`內容種類必須是 ${kind}`] } }

  let instance: ContentPayload
  try {
    instance = instantiate(kind, value)
  } catch {
    return { ok: false, fieldErrors: { kind: ['內容格式不正確'] } }
  }
  const errors = validateSync(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
    validationError: { target: false, value: false },
  })
  const fieldErrors = errors.length > 0 ? toFieldErrors(errors) : {}
  addCrossFieldErrors(instance, fieldErrors)
  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors }

  const plain = toPlainJson(instance)
  if (!isRecord(plain)) return { ok: false, fieldErrors: { kind: ['內容格式不正確'] } }
  for (const field of RICH_TEXT_FIELDS[kind]) {
    const doc = plain[field]
    if (doc === null) continue
    const result = validateRichText(doc)
    if (!result.ok) return { ok: false, fieldErrors: { [field]: result.errors } }
    plain[field] = result.doc
  }
  const typed = readPayload(kind, plain)
  if (typed === undefined) return { ok: false, fieldErrors: { kind: ['內容格式不正確'] } }
  return { ok: true, payload: typed }
}

function addCrossFieldErrors(payload: ContentPayload, fieldErrors: FieldErrors): void {
  if (payload.kind === 'EVENT') {
    if (payload.endTime !== null && payload.startTime === null && fieldErrors.endTime === undefined) {
      fieldErrors.endTime = ['填寫結束時間時必須有開始時間']
    } else if (
      typeof payload.endTime === 'string' &&
      typeof payload.startTime === 'string' &&
      fieldErrors.endTime === undefined &&
      fieldErrors.startTime === undefined &&
      payload.endTime <= payload.startTime
    ) {
      fieldErrors.endTime = ['結束時間必須晚於開始時間']
    }
  }
  if (payload.kind === 'HOME' && fieldErrors.sections === undefined && Array.isArray(payload.sections)) {
    const types = payload.sections.map((section) => section.type)
    const complete = types.length === HOME_SECTION_TYPES.length && HOME_SECTION_TYPES.every((type) => types.includes(type))
    if (!complete) fieldErrors.sections = ['六個首頁區塊（主視覺、介紹、服務、活動、道長、聯絡）必須各出現一次']
  }
}

// 讀取已驗證保存的 payload（資料庫 JSONB）。kind 不符或不是物件時回傳 undefined
export function readPayload(kind: ContentKind, value: unknown): ContentPayload | undefined {
  if (!isRecord(value) || value.kind !== kind) return undefined
  return instantiate(kind, value)
}

// 轉成純 JSON（去除 class 原型與 undefined）；寫入 JSONB 與比較用
export function toPlainJson(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : toPlainJson(item)))
  if (typeof value === 'object') {
    const result: JsonRecord = {}
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) result[key] = toPlainJson(item)
    }
    return result
  }
  return null
}

// 結構相等（物件鍵順序不影響）；判斷「已是目前版本」、未發布變更
export function jsonEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, index) => jsonEquals(item, b[index]))
  }
  if (isRecord(a) && isRecord(b)) {
    const keysA = Object.keys(a).filter((key) => a[key] !== undefined)
    const keysB = Object.keys(b).filter((key) => b[key] !== undefined)
    if (keysA.length !== keysB.length) return false
    return keysA.every((key) => jsonEquals(a[key], b[key]))
  }
  return false
}

// 頂層欄位的差異（稽核紀錄只記欄位名）
export function changedTopLevelFields(before: unknown, after: unknown): string[] {
  if (!isRecord(before) || !isRecord(after)) return []
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  return [...keys].filter((key) => !jsonEquals(before[key], after[key])).sort()
}

// 草稿名稱／標題
export function payloadTitle(payload: ContentPayload | undefined): string {
  if (payload === undefined) return '（無法讀取）'
  switch (payload.kind) {
    case 'HOME':
      return '首頁'
    case 'SITE_SETTINGS':
      return '網站資訊'
    case 'EVENT':
      return payload.title.trim() || '（未命名活動）'
    case 'TEMPLE':
      return payload.name.trim() || '宮廟資料'
    default:
      return payload.name.trim() || '（未命名）'
  }
}

export function payloadSortOrder(payload: ContentPayload | undefined): number | null {
  if (payload === undefined) return null
  switch (payload.kind) {
    case 'SERVICE':
    case 'EVENT':
    case 'DEITY':
    case 'PRIEST':
      return payload.sortOrder
    default:
      return null
  }
}

export type { RichTextDoc }
