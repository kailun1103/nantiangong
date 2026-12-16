import { parseHeroVariant } from '../content/public-image'

// 媒體模組共用常數

// 衍生圖規格：WebP、長邊像素、不放大小圖。網址 /media/{mediaId}/{variant}
export const MEDIA_VARIANTS = ['w400', 'w960', 'w1600', 'w2400'] as const
export type MediaVariantName = (typeof MEDIA_VARIANTS)[number]

export const MEDIA_VARIANT_LONG_EDGE: Readonly<Record<MediaVariantName, number>> = {
  w400: 400,
  w960: 960,
  w1600: 1600,
  w2400: 2400,
}

export function isMediaVariantName(value: string): value is MediaVariantName {
  return MEDIA_VARIANTS.some((variant) => variant === value)
}

// 首頁主視覺高解析版（hero-{焦點}-{寬}、hero-full-{寬}）的資料列前綴；只在首頁主視覺產生，後台媒體庫不列出
export const HERO_VARIANT_PREFIX = 'hero-'

// /media/{mediaId}/{variant} 可提供的規格：一般衍生圖與首頁主視覺高解析版
export function isServableVariantName(value: string): boolean {
  return isMediaVariantName(value) || parseHeroVariant(value) !== null
}

// 後台縮圖與預覽使用的衍生圖
export const THUMBNAIL_VARIANT: MediaVariantName = 'w400'
export const PREVIEW_VARIANT: MediaVariantName = 'w960'

// 衍生圖輸出品質
export const WEBP_QUALITY = 82

// 允許的原檔格式（以 Sharp 實際解碼結果判斷，不看副檔名）
export const ACCEPTED_FORMATS = {
  jpeg: { mime: 'image/jpeg', extension: 'jpg' },
  png: { mime: 'image/png', extension: 'png' },
  webp: { mime: 'image/webp', extension: 'webp' },
} as const
export type AcceptedFormat = keyof typeof ACCEPTED_FORMATS

export function isAcceptedFormat(value: string): value is AcceptedFormat {
  return value === 'jpeg' || value === 'png' || value === 'webp'
}

// 初始分類；分類為自由文字，這些是建議值
export const DEFAULT_MEDIA_CATEGORIES = ['宮廟', '神明', '道長', '活動', '其他', '未分類'] as const
// 沒有指定分類的媒體（上傳未選、清空分類、匯入）一律歸入此分類；篩選此分類時也包含舊資料的 null
export const UNCATEGORIZED = '未分類'
// 匯入指令建立的媒體分類
export const IMPORT_CATEGORY = UNCATEGORIZED

// 媒體「最後更新者」採計的操作（實際改變媒體的動作；被拒絕的刪除、檔案清理失敗不算）
export const MEDIA_EDIT_ACTIONS = ['media.uploaded', 'media.imported', 'media.updated', 'media.trashed', 'media.restored', 'media.retried'] as const

// 欄位長度上限
export const MEDIA_TITLE_MAX = 120
export const MEDIA_CATEGORY_MAX = 30
export const MEDIA_TAG_MAX = 30
export const MEDIA_TAGS_MAX_COUNT = 20
// 預設替代文字會在選圖時帶入內容；須與內容圖片替代文字上限（content-limits imageAlt、長文 mediaImage alt）一致
export const MEDIA_ALT_MAX = 200

// 上限的顯示文字（例如 75 MiB）；不足 1 MiB 時以 KiB 表示，非整數時無條件捨去到小數一位（不誇大上限）
export function formatByteLimit(bytes: number): string {
  const format = (value: number): string => (Number.isInteger(value) ? String(value) : (Math.floor(value * 10) / 10).toFixed(1))
  if (bytes >= 1024 * 1024) return `${format(bytes / 1024 / 1024)} MiB`
  if (bytes >= 1024) return `${format(bytes / 1024)} KiB`
  return `${bytes} bytes`
}

// 稽核紀錄的資源種類
export const MEDIA_AUDIT_RESOURCE = 'media_asset'

// 處理中超過此時間仍未完成，視為中斷，可重新處理
export const STALE_PROCESSING_MS = 10 * 60 * 1000

// staging 內超過此時間的暫存檔會在啟動時清除
export const STAGING_MAX_AGE_MS = 24 * 60 * 60 * 1000
