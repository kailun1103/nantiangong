import type { Prisma } from '../../generated/prisma/client'
import { MediaStatus } from '../../generated/prisma/enums'
import type { MediaDetailDto, MediaListItemDto, MediaVariantDto } from './dto/media.dto'
import {
  ACCEPTED_FORMATS,
  isMediaVariantName,
  MEDIA_VARIANTS,
  PREVIEW_VARIANT,
  STALE_PROCESSING_MS,
  THUMBNAIL_VARIANT,
  type MediaVariantName,
} from './media.constants'

// 列表與詳細共用的查詢欄位；只取一般衍生圖（首頁主視覺高解析版 hero-* 不在媒體庫列出）
export const mediaListInclude = {
  variants: { where: { variant: { in: [...MEDIA_VARIANTS] } }, select: { variant: true, width: true, height: true, bytes: true } },
  _count: { select: { usages: true } },
} satisfies Prisma.MediaAssetInclude

export const mediaDetailInclude = {
  ...mediaListInclude,
  createdBy: { select: { id: true, displayName: true } },
} satisfies Prisma.MediaAssetInclude

export type MediaListRow = Prisma.MediaAssetGetPayload<{ include: typeof mediaListInclude }>
export type MediaDetailRow = Prisma.MediaAssetGetPayload<{ include: typeof mediaDetailInclude }>

// 圖片網址：不可變的 media ID＋variant；不在 /api/v1 前綴下
export function mediaVariantUrl(mediaId: string, variant: MediaVariantName): string {
  return `/media/${mediaId}/${variant}`
}

// 預設焦點為中心
const DEFAULT_FOCAL = 0.5

// 各格式可沿用的原檔副檔名（小寫）
const KEEP_EXTENSIONS: Readonly<Record<string, readonly string[]>> = {
  [ACCEPTED_FORMATS.jpeg.mime]: ['jpg', 'jpeg'],
  [ACCEPTED_FORMATS.png.mime]: ['png'],
  [ACCEPTED_FORMATS.webp.mime]: ['webp'],
}

// 下載原檔的檔名：副檔名一律符合實際格式。原檔名的副檔名不符時在後面補上（例如 JPEG 檔被命名為 evil.html，下載為 evil.html.jpg），
// 避免夾帶其他內容的圖片存到電腦後被當成網頁等其他類型開啟
export function originalDownloadFilename(originalFilename: string, mime: string): string {
  const format = Object.values(ACCEPTED_FORMATS).find((item) => item.mime === mime)
  const extension = format?.extension ?? 'bin'
  const current = /\.([^.]+)$/.exec(originalFilename)?.[1]?.toLowerCase()
  if (current !== undefined && (KEEP_EXTENSIONS[mime] ?? []).includes(current)) return originalFilename
  return `${originalFilename}.${extension}`
}

// 處理失敗，或處理中但已超過合理時間（程序中斷）時可重新處理
export function canRetryProcessing(row: { status: MediaStatus; updatedAt: Date }, now: Date = new Date()): boolean {
  if (row.status === MediaStatus.FAILED) return true
  return row.status === MediaStatus.PROCESSING && now.getTime() - row.updatedAt.getTime() > STALE_PROCESSING_MS
}

function toVariantDtos(row: MediaListRow): MediaVariantDto[] {
  if (row.status !== MediaStatus.READY) return []
  const order = (name: string): number => MEDIA_VARIANTS.findIndex((variant) => variant === name)
  return row.variants
    .flatMap((item) => {
      const name = item.variant
      if (!isMediaVariantName(name)) return []
      return [{ variant: name, width: item.width, height: item.height, bytes: item.bytes, url: mediaVariantUrl(row.id, name) }]
    })
    .sort((a, b) => order(a.variant) - order(b.variant))
}

export function toMediaListItemDto(row: MediaListRow, now: Date = new Date()): MediaListItemDto {
  const variants = toVariantDtos(row)
  const has = (name: MediaVariantName): boolean => variants.some((item) => item.variant === name)
  return {
    id: row.id,
    title: row.title,
    originalFilename: row.originalFilename,
    mime: row.mime,
    bytes: row.bytes,
    width: row.width,
    height: row.height,
    status: row.status,
    processingError: row.status === MediaStatus.FAILED ? (row.processingError ?? '處理失敗') : null,
    canRetry: canRetryProcessing(row, now),
    category: row.category,
    tags: row.tags,
    defaultAlt: row.defaultAlt,
    focalX: row.focalX ?? DEFAULT_FOCAL,
    focalY: row.focalY ?? DEFAULT_FOCAL,
    version: row.version,
    trashedAt: row.trashedAt === null ? null : row.trashedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    usageCount: row._count.usages,
    thumbnailUrl: has(THUMBNAIL_VARIANT) ? mediaVariantUrl(row.id, THUMBNAIL_VARIANT) : null,
    previewUrl: has(PREVIEW_VARIANT) ? mediaVariantUrl(row.id, PREVIEW_VARIANT) : null,
    variants,
  }
}

// updatedBy：最近一筆實際變更的操作者（由操作紀錄取得）；匯入或沒有紀錄時為 null
export function toMediaDetailDto(
  row: MediaDetailRow,
  updatedBy: { id: string; displayName: string } | null,
  now: Date = new Date(),
): MediaDetailDto {
  return {
    ...toMediaListItemDto(row, now),
    sha256: row.sha256,
    // 匯入指令建立的媒體沒有後台操作者
    source: row.createdById === null ? 'IMPORT' : 'UPLOAD',
    createdBy: row.createdBy === null ? null : { id: row.createdBy.id, displayName: row.createdBy.displayName },
    updatedBy: updatedBy === null ? null : { id: updatedBy.id, displayName: updatedBy.displayName },
  }
}
