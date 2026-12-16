import { Prisma } from '../../generated/prisma/client'
import type { MediaStatus } from '../../generated/prisma/enums'
import type { PrismaService } from '../../database/prisma.service'
import type { TransactionClient } from '../../database/transactions'
import { parseHeroVariant, PUBLIC_VARIANTS, type PublicMediaInfo } from './public-image'
import type { ImageRefDto } from './dto/common.dto'
export { PUBLIC_VARIANTS, imageZoom, toPublicImage, type PublicMediaInfo } from './public-image'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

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

type MediaReader = Pick<PrismaService, 'mediaAsset'>

// 批次讀取公開圖片需要的媒體與衍生圖；首頁主視覺高解析版（hero-*）另放 heroVariants，只有 toPublicImage(…, { hero: true }) 會用到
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
      heroVariants: asset.variants.filter((variant) => parseHeroVariant(variant.variant) !== null),
    })
  }
  return result
}
