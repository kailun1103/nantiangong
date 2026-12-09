import { hasControlChars } from '../rich-text/links'

/*
 * 公開圖片 DTO 與回應式圖片的計算。
 * API 回傳：{ mediaId, alt, focalX, focalY, width, height, src, srcSet: [{ url, width }] }
 * url 為 /media/{mediaId}/{variant}（w400／w960／w1600／w2400，依實際存在的衍生圖）。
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
  width: number
  height: number
  src: string
  srcSet: PublicImageSource[]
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
export function toSrcSet(image: PublicImage): string {
  const seen = new Set<number>()
  return image.srcSet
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
