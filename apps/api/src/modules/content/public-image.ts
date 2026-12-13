import { CONTENT_LIMITS } from './content-limits'
import type { ImageRefDto } from './dto/common.dto'
import type { PublicImageDto } from './dto/public.dto'

// 公開圖片使用的衍生圖（依寬度）；預設顯示 w1600，沒有時退而求其次
export const PUBLIC_VARIANTS = ['w400', 'w960', 'w1600', 'w2400'] as const
const PREFERRED_SRC_VARIANTS = ['w1600', 'w960', 'w2400', 'w400'] as const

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
