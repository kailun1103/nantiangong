import { Prisma } from '../../generated/prisma/client'
import type { MediaStatus } from '../../generated/prisma/enums'
import type { PrismaService } from '../../database/prisma.service'
import type { TransactionClient } from '../../database/transactions'
import { CONTENT_LIMITS } from './content-limits'
import type { ImageRefDto } from './dto/common.dto'
import type { PublicImageDto } from './dto/public.dto'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// 公開圖片使用的衍生圖（依寬度）；預設顯示 w1600，沒有時退而求其次
export const PUBLIC_VARIANTS = ['w400', 'w960', 'w1600', 'w2400'] as const
const PREFERRED_SRC_VARIANTS = ['w1600', 'w960', 'w2400', 'w400'] as const

export interface LockedMedia {
  id: string
  status: MediaStatus
  trashed: boolean
  defaultAlt: string
}

// 依 id 排序對引用的媒體加 FOR SHARE（鎖定順序在 content_entries 之後）。
// 媒體回收／刪除會以 FOR UPDATE 取得同一列並檢查引用，因此兩邊不會交錯。
export async function lockMediaForShare(tx: TransactionClient, ids: readonly string[]): Promise<Map<string, LockedMedia>> {
  const sorted = [...new Set(ids.map((id) => id.toLowerCase()))].sort()
  const result = new Map<string, LockedMedia>()
  if (sorted.length === 0) return result
  const invalid = sorted.find((id) => !UUID_PATTERN.test(id))
  if (invalid !== undefined) throw new Error(`媒體 id 不是 UUID：${invalid}`)
  const rows = await tx.$queryRaw<Array<{ id: string; status: MediaStatus; trashed: boolean; default_alt: string }>>(
    Prisma.sql`SELECT "id"::text AS "id", "status", ("trashed_at" IS NOT NULL) AS "trashed", "default_alt"
      FROM "media_assets" WHERE "id" = ANY(${sorted}::uuid[]) ORDER BY "id" FOR SHARE`,
  )
  for (const row of rows) {
    result.set(row.id, { id: row.id, status: row.status, trashed: row.trashed, defaultAlt: row.default_alt })
  }
  return result
}

// 發布時固化：替代文字空白時帶入媒體的預設替代文字（焦點、放大倍率照舊）
export function resolveImageRef(image: ImageRefDto, media: LockedMedia | undefined): ImageRefDto {
  if (image.alt.trim() !== '' || media === undefined) return image
  return { ...image, alt: media.defaultAlt }
}

// 放大倍率：舊資料沒有此欄位時為 1
export function imageZoom(image: Pick<ImageRefDto, 'zoom'>): number {
  const zoom = image.zoom
  return typeof zoom === 'number' && Number.isFinite(zoom) ? Math.min(CONTENT_LIMITS.imageZoom.max, Math.max(CONTENT_LIMITS.imageZoom.min, zoom)) : 1
}

export interface PublicMediaInfo {
  id: string
  ready: boolean
  width: number | null
  height: number | null
  variants: Array<{ variant: string; width: number; height: number }>
}

type MediaReader = Pick<PrismaService, 'mediaAsset'>

// 批次讀取公開圖片需要的媒體與衍生圖
export async function loadPublicMedia(prisma: MediaReader, ids: Iterable<string>): Promise<Map<string, PublicMediaInfo>> {
  const unique = [...new Set([...ids].map((id) => id.toLowerCase()))].filter((id) => UUID_PATTERN.test(id))
  const result = new Map<string, PublicMediaInfo>()
  if (unique.length === 0) return result
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: unique } },
    select: {
      id: true,
      status: true,
      trashedAt: true,
      width: true,
      height: true,
      variants: { select: { variant: true, width: true, height: true } },
    },
  })
  for (const asset of assets) {
    result.set(asset.id, {
      id: asset.id,
      ready: asset.status === 'READY' && asset.trashedAt === null,
      width: asset.width,
      height: asset.height,
      variants: asset.variants.filter((variant) => PUBLIC_VARIANTS.some((name) => name === variant.variant)),
    })
  }
  return result
}

// 公開圖片 DTO；媒體不存在、未完成、已回收或沒有衍生圖時為 null
export function toPublicImage(image: ImageRefDto | null, media: Map<string, PublicMediaInfo>): PublicImageDto | null {
  if (image === null) return null
  const info = media.get(image.mediaId.toLowerCase())
  if (info === undefined || !info.ready || info.variants.length === 0) return null
  // 依寬度排序；寬度相同時規格小的在前（去除重複寬度時保留較小的規格）
  const rank = (name: string): number => PUBLIC_VARIANTS.findIndex((variant) => variant === name)
  const variants = [...info.variants].sort((a, b) => a.width - b.width || rank(a.variant) - rank(b.variant))
  const preferred =
    PREFERRED_SRC_VARIANTS.map((name) => variants.find((variant) => variant.variant === name)).find((variant) => variant !== undefined) ??
    variants[variants.length - 1]
  const largest = variants[variants.length - 1]
  const url = (variant: string): string => `/media/${info.id}/${variant}`
  return {
    mediaId: info.id,
    alt: image.alt,
    focalX: image.focalX,
    focalY: image.focalY,
    zoom: imageZoom(image),
    width: info.width ?? largest.width,
    height: info.height ?? largest.height,
    src: url(preferred.variant),
    srcSet: uniqueByWidth(variants).map((variant) => ({ url: url(variant.variant), width: variant.width })),
  }
}

// 原圖比衍生圖規格小時，較大的規格不放大、寬度相同；srcset 同一寬度只列一次（重複寬度在 HTML 規格中是錯誤）。輸入須已依寬度排序
function uniqueByWidth<T extends { width: number }>(sorted: readonly T[]): T[] {
  return sorted.filter((item, index) => index === 0 || item.width !== sorted[index - 1].width)
}
