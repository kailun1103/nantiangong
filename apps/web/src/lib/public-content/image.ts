import type { CSSProperties } from 'react'
import { hasControlChars } from '../rich-text/links'

/*
 * 公開圖片 DTO 與回應式圖片的計算。
 * API 回傳：{ mediaId, alt, focalX, focalY, zoom, width, height, src, srcSet: [{ url, width }], wideSrcSet? }
 * url 為 /media/{mediaId}/{variant}（w400／w960／w1600／w2400，依實際存在的衍生圖）。
 * 首頁主視覺另有高解析版：srcSet 可能多出整張圖 hero-full-{寬}，wideSrcSet 為依 focalY 裁成 4:3 的橫幅 hero-{焦點}-{寬}。
 */

export interface PublicImageSource {
  url: string
  width: number
}

export interface PublicImage {
  mediaId: string
  alt: string
  /** 焦點（0..1），裁切時依此設定 object-position */
  focalX: number
  focalY: number
  /** 放大倍率（1–3）：1 為填滿版面框；大於 1 時以焦點為中心放大 */
  zoom: number
  width: number
  height: number
  src: string
  srcSet: PublicImageSource[]
  /**
   * 只有首頁主視覺：從原檔依 focalY 裁成 4:3 的高解析橫幅（依寬度由小到大）。
   * 版面框寬高比 ≥ 4:3 時，用同一個 object-position 與放大倍率顯示，看到的範圍與整張圖相同；版面框比 4:3 窄時不可使用。
   * 還沒產生時沒有此欄位
   */
  wideSrcSet?: PublicImageSource[]
  /** 與 wideSrcSet 相同裁切的 AVIF 橫幅；瀏覽器不支援 AVIF 時改用 wideSrcSet */
  wideAvifSrcSet?: PublicImageSource[]
  /** 整張圖的極小模糊預覽（data URI），照片下載完之前墊在底下 */
  placeholder?: string
}

/** 長文圖片沒有尺寸資訊，固定使用 w960 衍生圖 */
export const RICH_TEXT_IMAGE_VARIANT = 'w960'

/** 分享預覽圖建議寬度（Facebook／LINE 建議 1200px 左右） */
const OG_TARGET_WIDTH = 1200

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.min(1, Math.max(0, value))
}

/** 圖片網址只接受站內路徑（/media/...），不輸出外部或協定相對網址 */
export function isSafeImageUrl(url: string): boolean {
  return url.startsWith('/') && !/^\/[/\\]/.test(url) && !/\s/.test(url) && !hasControlChars(url)
}

/**
 * srcset 字串：只列安全網址，依寬度由小到大。
 * 原圖比衍生圖規格小時，數個衍生圖不放大、寬度相同（例如 400px 寬的圖，w960／w1600／w2400 都是 400w）；
 * 同一寬度只保留第一張，避免 srcset 出現重複的寬度描述（HTML 規範不允許，瀏覽器也只會用第一張）。
 */
export function toSrcSet(image: Pick<PublicImage, 'srcSet'>): string {
  return sourcesToSrcSet(image.srcSet)
}

// 首頁主視覺高解析版的衍生圖名稱：整張圖 hero-full-{寬}、橫幅 hero-{焦點四位數}-{寬}（與 API 的 parseHeroVariant 相同）
const HERO_VARIANT_URL = /\/hero-(?:full|\d{4})-\d{3,5}(?=$|[\s,?#])/

/** 網址（或 srcset 字串）裡有沒有首頁主視覺的高解析版（hero-*） */
export function hasHeroVariant(value: string): boolean {
  return HERO_VARIANT_URL.test(value)
}

/** 拿掉高解析版（hero-*），只留一般衍生圖 w400…w2400：高解析版載入失敗時退回用 */
export function withoutHeroVariants<T extends Pick<PublicImage, 'srcSet'>>(image: T): T {
  return { ...image, srcSet: image.srcSet.filter((source) => !hasHeroVariant(source.url)) }
}

/** 4:3 高解析橫幅的 srcset 字串（規則同 toSrcSet）；沒有橫幅時為空字串 */
export function toWideSrcSet(image: Pick<PublicImage, 'wideSrcSet'>): string {
  return sourcesToSrcSet(image.wideSrcSet ?? [])
}

/** AVIF 橫幅的 srcset 字串；沒有時為空字串 */
export function toWideAvifSrcSet(image: Pick<PublicImage, 'wideAvifSrcSet'>): string {
  return sourcesToSrcSet(image.wideAvifSrcSet ?? [])
}

/** 模糊預覽圖的樣式：與照片相同的焦點與倍率，換成清晰照片時畫面不會跳動。只接受 WebP 的 base64 data URI */
export function toPlaceholderStyle(image: Pick<PublicImage, 'placeholder' | 'focalX' | 'focalY' | 'zoom'>): CSSProperties | null {
  if (!image.placeholder || !/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(image.placeholder)) return null
  const { objectPosition, ...zoom } = toImageStyle(image)
  return { ...zoom, backgroundImage: `url("${image.placeholder}")`, backgroundSize: 'cover', backgroundPosition: objectPosition }
}

function sourcesToSrcSet(sources: readonly PublicImageSource[]): string {
  const seen = new Set<number>()
  return sources
    .filter((source) => isSafeImageUrl(source.url) && Number.isFinite(source.width) && source.width > 0)
    .map((source) => ({ url: source.url, width: Math.round(source.width) }))
    .sort((a, b) => a.width - b.width)
    .filter((source) => {
      if (seen.has(source.width)) return false
      seen.add(source.width)
      return true
    })
    .map((source) => `${source.url} ${source.width}w`)
    .join(', ')
}

/** 依焦點設定 object-position，裁切時保留主體 */
export function toObjectPosition(image: Pick<PublicImage, 'focalX' | 'focalY'>): string {
  const x = Math.round(clamp01(image.focalX) * 1000) / 10
  const y = Math.round(clamp01(image.focalY) * 1000) / 10
  return `${x}% ${y}%`
}

/** 顯示用的放大倍率：夾在 1–3，不是數字時為 1 */
export function toZoom(image: Pick<PublicImage, 'zoom'>): number {
  return Number.isFinite(image.zoom) ? Math.min(3, Math.max(1, image.zoom)) : 1
}

/**
 * 圖片的裁切樣式：object-position 依焦點；放大時以 CSS scale 放大，原點設在同一焦點，
 * 讓焦點留在原位、周圍畫面放大（倍率 ≥ 1，放大後仍填滿外框，不露底）。
 * 用 scale 屬性而不是 transform，與滑鼠移入的 transform 動畫可以疊加。
 */
export function toImageStyle(image: Pick<PublicImage, 'focalX' | 'focalY' | 'zoom'>): CSSProperties {
  const position = toObjectPosition(image)
  const zoom = toZoom(image)
  if (zoom <= 1) return { objectPosition: position }
  return { objectPosition: position, transformOrigin: position, scale: String(Math.round(zoom * 100) / 100) }
}

/** 長文圖片的衍生圖網址；mediaId 已在 parse 時驗證為 UUID */
export function richTextImageUrl(mediaId: string): string {
  return `/media/${encodeURIComponent(mediaId)}/${RICH_TEXT_IMAGE_VARIANT}`
}

export interface OgImage {
  /** 站內路徑，輸出 meta 時再接上 APP_ORIGIN */
  path: string
  width: number
  height: number
  alt: string
}

/** 分享預覽圖：取寬度最接近且不小於 1200 的衍生圖，沒有就取最大的一張 */
export function pickOgImage(image: PublicImage | null | undefined): OgImage | null {
  if (!image) return null
  const sources = image.srcSet.filter((source) => isSafeImageUrl(source.url) && source.width > 0).sort((a, b) => a.width - b.width)
  const chosen = sources.find((source) => source.width >= OG_TARGET_WIDTH) ?? sources.at(-1)
  const ratio = image.width > 0 && image.height > 0 ? image.height / image.width : null
  if (chosen) {
    return {
      path: chosen.url,
      width: Math.round(chosen.width),
      height: ratio ? Math.round(chosen.width * ratio) : 0,
      alt: image.alt,
    }
  }
  if (!isSafeImageUrl(image.src)) return null
  return { path: image.src, width: image.width, height: image.height, alt: image.alt }
}
