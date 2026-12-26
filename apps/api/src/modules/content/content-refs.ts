import type { ContentKind } from '../../generated/prisma/enums'
import type { ImageRefDto, RichTextDocDto } from './dto/common.dto'
import type { ContentPayload } from './dto/payloads.dto'
import { validateRichText } from './validation/rich-text'

// 由驗證後的 payload 產生 content_media_refs／content_entry_refs 的資料（field_path 在同一 scope 內唯一）

export interface MediaRefInput {
  fieldPath: string
  mediaId: string
}

export interface EntryRefInput {
  fieldPath: string
  targetEntryId: string
  // 引用對象必須是此種類
  targetKind: ContentKind
}

type ImageField = { path: string; image: ImageRefDto | null }
type RichTextField = { path: string; doc: RichTextDocDto | null }

function imageFields(payload: ContentPayload): ImageField[] {
  switch (payload.kind) {
    case 'HOME':
      return [
        { path: 'heroImage', image: payload.heroImage },
        { path: 'interiorImage', image: payload.interiorImage },
        { path: 'seo.ogImage', image: payload.seo.ogImage },
      ]
    case 'TEMPLE':
      return [
        { path: 'image', image: payload.image },
        { path: 'seo.ogImage', image: payload.seo.ogImage },
      ]
    case 'SITE_SETTINGS':
      return [
        { path: 'seo.ogImage', image: payload.seo.ogImage },
        // Cloudflare 預覽站直接讀保存的 JSON，之前保存的網站資訊沒有 servicesBanner
        { path: 'servicesBanner.image', image: payload.servicesBanner?.image ?? null },
      ]
    case 'SERVICE':
      return [
        { path: 'image', image: payload.image },
        // Cloudflare 預覽站直接讀保存的 JSON，之前保存的服務沒有 offerings
        ...(payload.offerings?.items ?? []).map((item, index) => ({ path: `offerings.items.${index}.image`, image: item.image })),
        { path: 'seo.ogImage', image: payload.seo.ogImage },
      ]
    case 'EVENT':
      return [
        { path: 'cover', image: payload.cover },
        { path: 'seo.ogImage', image: payload.seo.ogImage },
      ]
    case 'DEITY':
    case 'PRIEST':
      return [{ path: 'image', image: payload.image }]
  }
}

export function richTextFields(payload: ContentPayload): RichTextField[] {
  switch (payload.kind) {
    case 'HOME':
    case 'SERVICE':
      return [{ path: 'intro', doc: payload.intro }]
    case 'TEMPLE':
      return [{ path: 'history', doc: payload.history }]
    case 'SITE_SETTINGS':
      return [{ path: 'privacyNotice', doc: payload.privacyNotice }]
    case 'EVENT':
    case 'DEITY':
      return [{ path: 'description', doc: payload.description }]
    case 'PRIEST':
      return [{ path: 'bio', doc: payload.bio }]
  }
}

// payload 內所有圖片引用（含 SEO 分享圖與長文 mediaImage）
export function collectMediaRefs(payload: ContentPayload): MediaRefInput[] {
  const refs: MediaRefInput[] = []
  for (const { path, image } of imageFields(payload)) {
    if (image !== null) refs.push({ fieldPath: path, mediaId: image.mediaId.toLowerCase() })
  }
  for (const { path, doc } of richTextFields(payload)) {
    if (doc === null) continue
    const result = validateRichText(doc)
    if (!result.ok) continue
    for (const usage of result.media) refs.push({ fieldPath: `${path}.${usage.path}`, mediaId: usage.mediaId })
  }
  return refs
}

// payload 內對其他內容的引用
export function collectEntryRefs(payload: ContentPayload): EntryRefInput[] {
  if (payload.kind === 'HOME') {
    return [
      ...payload.featuredServiceIds.map((id, index) => ({
        fieldPath: `featuredServiceIds.${index}`,
        targetEntryId: id.toLowerCase(),
        targetKind: 'SERVICE' as const,
      })),
      ...payload.featuredPriestIds.map((id, index) => ({
        fieldPath: `featuredPriestIds.${index}`,
        targetEntryId: id.toLowerCase(),
        targetKind: 'PRIEST' as const,
      })),
    ]
  }
  if (payload.kind === 'TEMPLE' && payload.mainDeityId !== null) {
    return [{ fieldPath: 'mainDeityId', targetEntryId: payload.mainDeityId.toLowerCase(), targetKind: 'DEITY' }]
  }
  return []
}

// 引用欄位的中文說明（下架／封存被擋時列出來源）
export function describeRefField(sourceKind: ContentKind, fieldPath: string): string {
  if (sourceKind === 'HOME' && fieldPath.startsWith('featuredServiceIds')) return '首頁的精選服務'
  if (sourceKind === 'HOME' && fieldPath.startsWith('featuredPriestIds')) return '首頁的精選道長'
  if (sourceKind === 'TEMPLE' && fieldPath === 'mainDeityId') return '宮廟資料的主祀神明'
  return fieldPath
}
