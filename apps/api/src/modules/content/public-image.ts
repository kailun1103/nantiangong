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

/*
 * 首頁主視覺高解析版（只給首頁主視覺用；API 由原檔用 sharp 產生，預覽站由本機腳本產生後上傳）。
 * - 寬螢幕橫幅 hero-{焦點}-{寬}：原圖比 4:3 窄（直式、接近方形）時，取原檔全寬、依 focalY 裁成 4:3：
 *   裁切框高 Hb = 寬 ÷ (4/3)，上緣 = (原圖高 − Hb) × focalY（與 object-fit: cover + object-position 的算法相同），
 *   因此版面框寬高比 ≥ 4:3 時，用同一個 focalY 顯示橫幅與顯示整張圖，看到的範圍完全一樣。
 *   寬度：HERO_WIDE_WIDTHS 中比原圖寬小的，原圖寬超過 3840 時再加原圖寬（不放大；原圖寬 ≤ 1920 時只做一張原圖寬）。
 * - 高解析整張圖 hero-full-{寬}：原圖比 4:3 窄時只做 HERO_FULL_WIDTHS 中比原圖寬小、且比一般衍生圖最大寬度更大的（給直拿的平板）；
 *   原圖本來就比 4:3 寬（橫式）時不裁，整張圖做 HERO_WIDE_WIDTHS 中比原圖寬小的（＋原圖寬超過 3840 時的原圖寬），不另做橫幅。
 * 產生規則在 apps/api/src/modules/media/hero/hero-variant-plan.ts 與 cloudflare/hero-images.mjs（兩邊須一致）。
 * - WebP 品質 HERO_WEBP_QUALITY（與一般衍生圖相同；預覽站每次都重新下載照片，檔案小一點出現得比較快）。
 */
export const HERO_WIDE_ASPECT = 4 / 3
export const HERO_WIDE_WIDTHS = [1920, 2880, 3840] as const
export const HERO_FULL_WIDTHS = [2400] as const
export const HERO_WEBP_QUALITY = 82
const HERO_VARIANT_PATTERN = /^hero-(full|\d{4})-(\d{3,5})$/

/** 焦點 focalY（0–1）換成衍生圖名稱用的四位數，例如 0.38 → '0380' */
export function heroFocalKey(focalY: number): string {
  const value = Number.isFinite(focalY) ? Math.min(1, Math.max(0, focalY)) : 0.5
  return String(Math.round(value * 1000)).padStart(4, '0')
}

/** 首頁主視覺衍生圖名稱：橫幅 hero-0380-3840；整張圖 hero-full-2400 */
export function heroVariantName(focalKey: string | 'full', width: number): string {
  return `hero-${focalKey}-${Math.round(width)}`
}

/** 解析首頁主視覺衍生圖名稱；不是時回傳 null */
export function parseHeroVariant(name: string): { focalKey: string | 'full'; width: number } | null {
  const match = HERO_VARIANT_PATTERN.exec(name)
  return match === null ? null : { focalKey: match[1], width: Number(match[2]) }
}

export interface PublicMediaInfo {
  id: string
  ready: boolean
  width: number | null
  height: number | null
  variants: Array<{ variant: string; width: number; height: number }>
  /** 已產生的首頁主視覺高解析版（hero-*）；沒有時省略或空陣列 */
  heroVariants?: Array<{ variant: string; width: number; height: number }>
  /** 首頁主視覺的靜態檔（只有預覽站，由 cloudflare/hero-images.mjs --static 產生） */
  heroStatic?: HeroStatic
}

export interface HeroStatic {
  /** 橫幅裁切時的焦點；與首頁目前的焦點不同時不使用橫幅 */
  focalKey: string
  /** 4:3 橫幅 AVIF，依寬度由小到大 */
  avif: Array<{ url: string; width: number }>
  /** 整張圖縮到很小的 data URI；與焦點無關 */
  placeholder: string
}

export interface PublicImageOptions {
  /** 首頁主視覺：加入 hero-full-* 整張圖，並在有對應焦點的橫幅時提供 wideSrcSet */
  hero?: boolean
}

// 公開圖片 DTO；媒體不存在、未完成、已回收或沒有衍生圖時為 null
export function toPublicImage(image: ImageRefDto | null, media: Map<string, PublicMediaInfo>, options: PublicImageOptions = {}): PublicImageDto | null {
  if (image === null) return null
  const info = media.get(image.mediaId.toLowerCase())
  if (info === undefined || !info.ready || info.variants.length === 0) return null
  if (options.hero === true) return withHeroVariants(basicImage(image, info), image, info)
  return basicImage(image, info)
}

// 首頁主視覺：整張圖加上 hero-full-*（寬度重複時保留一般衍生圖）；有符合 focalY 的橫幅時另給 wideSrcSet
function withHeroVariants(base: PublicImageDto, image: ImageRefDto, info: PublicMediaInfo): PublicImageDto {
  const hero = (info.heroVariants ?? [])
    .map((variant) => ({ variant, parsed: parseHeroVariant(variant.variant) }))
    .filter((item): item is { variant: { variant: string; width: number; height: number }; parsed: { focalKey: string; width: number } } => item.parsed !== null)
  const key = heroFocalKey(image.focalY)
  const extra: Pick<PublicImageDto, 'wideAvifSrcSet' | 'placeholder'> = {}
  if (info.heroStatic !== undefined) {
    extra.placeholder = info.heroStatic.placeholder
    if (info.heroStatic.focalKey === key && info.heroStatic.avif.length > 0) extra.wideAvifSrcSet = info.heroStatic.avif
  }
  if (hero.length === 0) return { ...base, ...extra }
  const url = (variant: string): string => `/media/${info.id}/${variant}`
  const full = hero.filter((item) => item.parsed.focalKey === 'full').map((item) => ({ url: url(item.variant.variant), width: item.variant.width }))
  const srcSet = uniqueByWidth([...base.srcSet, ...full].sort((a, b) => a.width - b.width))
  const wide = hero
    .filter((item) => item.parsed.focalKey === key)
    .map((item) => ({ url: url(item.variant.variant), width: item.variant.width }))
    .sort((a, b) => a.width - b.width)
  const result: PublicImageDto = { ...base, ...extra, srcSet }
  if (wide.length > 0) result.wideSrcSet = uniqueByWidth(wide)
  return result
}

function basicImage(image: ImageRefDto, info: PublicMediaInfo): PublicImageDto {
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
