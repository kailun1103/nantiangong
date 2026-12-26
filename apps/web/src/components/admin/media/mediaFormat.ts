import type { CSSProperties } from 'react'
import type { MediaDetail, MediaUsage } from '../../../hooks/admin/media/api'
import type { StatusTone } from '../ui/StatusBadge'

/* 媒體庫共用的顯示格式：狀態、檔案大小、焦點與裁切比例 */

export type MediaAspect = 'hero' | 'square' | 'portrait' | 'cover'

export interface AspectPreset {
  aspect: MediaAspect
  label: string
  /** 寬／高 */
  ratio: number
  /** CSS aspect-ratio 值 */
  css: string
}

export const ASPECT_PRESETS: Record<MediaAspect, AspectPreset> = {
  hero: { aspect: 'hero', label: '橫幅', ratio: 16 / 9, css: '16 / 9' },
  cover: { aspect: 'cover', label: '封面', ratio: 16 / 10, css: '16 / 10' },
  square: { aspect: 'square', label: '方圖', ratio: 1, css: '1 / 1' },
  portrait: { aspect: 'portrait', label: '肖像', ratio: 4 / 5, css: '4 / 5' },
}

/** 裁切預覽順序：目前用途在前，其餘固定顯示橫幅、方圖、肖像 */
export function previewAspects(primary: MediaAspect | undefined): AspectPreset[] {
  const base: MediaAspect[] = ['hero', 'square', 'portrait']
  const ordered = primary ? [primary, ...base.filter((aspect) => aspect !== primary)] : base
  return ordered.map((aspect) => ASPECT_PRESETS[aspect])
}

/** 此用途在官網的實際裁切比例（例如手機 4 / 3、桌面 5 / 4）；ratio 為 CSS aspect-ratio 字串 */
export interface UsagePreview {
  label: string
  ratio: string
}

export interface CropFrame {
  key: string
  label: string
  /** CSS aspect-ratio 值 */
  css: string
  /** 是否為此用途的裁切 */
  primary: boolean
}

// 只接受「正數 / 正數」或單一正數，避免把任意字串寫進 style
const RATIO_PATTERN = /^\s*\d+(\.\d+)?\s*(\/\s*\d+(\.\d+)?\s*)?$/

function isValidRatio(ratio: string): boolean {
  if (!RATIO_PATTERN.test(ratio)) return false
  return ratio.split('/').every((part) => Number(part) > 0)
}

/**
 * 裁切預覽要顯示的框：有傳入此用途的實際比例時只顯示這些（與官網一致）；
 * 沒有時顯示目前用途的預設比例在前，其餘為通用比例。
 */
export function cropFrames(primary: MediaAspect | undefined, usage: readonly UsagePreview[] | undefined): CropFrame[] {
  const valid = (usage ?? []).filter((item) => item.label.trim() !== '' && isValidRatio(item.ratio))
  if (valid.length > 0) {
    return valid.map((item, index) => ({ key: `usage-${index}`, label: item.label, css: item.ratio.trim(), primary: true }))
  }
  return previewAspects(primary).map((preset) => ({ key: preset.aspect, label: preset.label, css: preset.css, primary: preset.aspect === primary }))
}

export function clampFocal(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100))
}

/** 焦點轉成 object-position，裁切時保留主體 */
export function focalToObjectPosition(focalX: number, focalY: number): string {
  return `${Math.round(clampFocal(focalX) * 100)}% ${Math.round(clampFocal(focalY) * 100)}%`
}

export function formatFocal(value: number): string {
  return `${Math.round(clampFocal(value) * 100)}%`
}

/* 放大倍率：1 為填滿版面框（與原本相同）；大於 1 時以焦點為中心放大，只取局部畫面 */

export const ZOOM_RANGE = { min: 1, max: 3, step: 0.05 } as const

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(ZOOM_RANGE.max, Math.max(ZOOM_RANGE.min, Math.round(value * 100) / 100))
}

/** 例如「1 倍」「1.5 倍」「1.25 倍」 */
export function formatZoom(value: number): string {
  return `${Number(clampZoom(value).toFixed(2))} 倍`
}

/** 圖片在版面框內的顯示設定（此用途）：焦點與放大倍率 */
export interface MediaDisplay {
  focalX: number
  focalY: number
  zoom: number
}

/**
 * 與官網相同的裁切樣式（object-fit: cover 另由 class 設定）：object-position 依焦點，
 * 放大時以 CSS scale 放大、原點在同一焦點，焦點留在原位。
 */
export function cropImageStyle({ focalX, focalY, zoom }: MediaDisplay): CSSProperties {
  const position = focalToObjectPosition(focalX, focalY)
  const scale = clampZoom(zoom)
  return scale > 1 ? { objectPosition: position, transformOrigin: position, scale: String(scale) } : { objectPosition: position }
}

/** CSS aspect-ratio 字串（例如 '4 / 3'、'1.91 / 1'、'1.5'）→ 寬／高；無效時為 null */
export function ratioValue(css: string): number | null {
  if (!isValidRatio(css)) return null
  const [width = '', height = '1'] = css.split('/')
  return Number(width) / Number(height)
}

/** 原圖上的可見範圍（0–1 的相對座標） */
export interface VisibleRegion {
  left: number
  top: number
  width: number
  height: number
}

/**
 * 版面框顯示的原圖範圍：先依 object-fit: cover 填滿外框，再以焦點為原點放大。
 * object-position 為 f% 時，原圖 f 處對齊外框 f 處；外框任一點 c 對應原圖 f + (c − f) × 可見比例。
 */
export function visibleRegion(imageRatio: number, frameRatio: number, display: MediaDisplay): VisibleRegion | null {
  if (!(imageRatio > 0) || !(frameRatio > 0)) return null
  const zoom = clampZoom(display.zoom)
  const width = Math.min(1, frameRatio / imageRatio) / zoom
  const height = Math.min(1, imageRatio / frameRatio) / zoom
  const fx = clampFocal(display.focalX)
  const fy = clampFocal(display.focalY)
  return { left: fx * (1 - width), top: fy * (1 - height), width, height }
}

export const MEDIA_STATUS_LABELS = {
  PROCESSING: '處理中',
  READY: '可使用',
  FAILED: '處理失敗',
} as const

export const MEDIA_STATUS_TONES: Record<keyof typeof MEDIA_STATUS_LABELS, StatusTone> = {
  PROCESSING: 'info',
  READY: 'success',
  FAILED: 'danger',
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function formatDimensions(width: number | null, height: number | null): string {
  return width !== null && height !== null ? `${width} × ${height}` : '尚未取得'
}

/* 編輯衝突：以開始編輯時的版本為基準，比對「其他人儲存的最新版本」與「自己的未存內容」 */

export interface MediaFieldValues {
  title: string
  category: string
  tags: string[]
  defaultAlt: string
  focalX: number
  focalY: number
}

export type MediaFieldKey = 'title' | 'category' | 'tags' | 'defaultAlt' | 'focal'

const MEDIA_FIELD_LABELS: Record<MediaFieldKey, string> = {
  title: '名稱',
  category: '分類',
  tags: '標籤',
  defaultAlt: '預設替代文字',
  focal: '預設焦點',
}

const MEDIA_FIELD_KEYS: readonly MediaFieldKey[] = ['title', 'category', 'tags', 'defaultAlt', 'focal']

export function mediaFieldValues(media: Pick<MediaDetail, 'title' | 'category' | 'tags' | 'defaultAlt' | 'focalX' | 'focalY'>): MediaFieldValues {
  return {
    title: media.title,
    category: media.category ?? '',
    tags: media.tags,
    defaultAlt: media.defaultAlt,
    focalX: clampFocal(media.focalX),
    focalY: clampFocal(media.focalY),
  }
}

/** 欄位的顯示文字；空值顯示「（未設定）」 */
export function displayMediaField(key: MediaFieldKey, values: MediaFieldValues): string {
  const text =
    key === 'tags'
      ? values.tags.join('、')
      : key === 'focal'
        ? `水平 ${formatFocal(values.focalX)}・垂直 ${formatFocal(values.focalY)}`
        : values[key]
  return text === '' ? '（未設定）' : text
}

/** 與基準相比改過的欄位 */
export function changedMediaFields(base: MediaFieldValues, next: MediaFieldValues): MediaFieldKey[] {
  return MEDIA_FIELD_KEYS.filter((key) => displayMediaField(key, base) !== displayMediaField(key, next))
}

export interface MediaConflictRow {
  key: MediaFieldKey
  label: string
  latest: string
  mine: string
  /** 自己改過這個欄位（套用時會以自己的內容為準） */
  changedByMe: boolean
}

/** 最新版本與自己的內容不同的欄位 */
export function mediaConflictRows(base: MediaFieldValues, latest: MediaFieldValues, mine: MediaFieldValues): MediaConflictRow[] {
  const mineChanged = changedMediaFields(base, mine)
  return MEDIA_FIELD_KEYS.filter((key) => displayMediaField(key, latest) !== displayMediaField(key, mine)).map((key) => ({
    key,
    label: MEDIA_FIELD_LABELS[key],
    latest: displayMediaField(key, latest),
    mine: displayMediaField(key, mine),
    changedByMe: mineChanged.includes(key),
  }))
}

/** 套用到最新版本時只送自己改過的欄位；沒改的欄位保留其他人的修改 */
export function mediaMergePatch(base: MediaFieldValues, mine: MediaFieldValues): Partial<MediaFieldValues> {
  const patch: Partial<MediaFieldValues> = {}
  for (const key of changedMediaFields(base, mine)) {
    if (key === 'focal') {
      patch.focalX = mine.focalX
      patch.focalY = mine.focalY
    } else if (key === 'tags') patch.tags = mine.tags
    else patch[key] = mine[key]
  }
  return patch
}

/** 複製用的純文字 */
export function mediaFieldsText(values: MediaFieldValues): string {
  return MEDIA_FIELD_KEYS.map((key) => `${MEDIA_FIELD_LABELS[key]}：${displayMediaField(key, values)}`).join('\n')
}

type UsageKind = MediaUsage['kind']

// 使用位置的欄位名稱：與各內容表單上的欄位標籤一致（API 的 fieldPath 是程式欄位路徑）
const IMAGE_FIELD_LABELS: Partial<Record<UsageKind, Record<string, string>>> = {
  HOME: { heroImage: '主視覺照片', interiorImage: '宮內照片' },
  TEMPLE: { image: '宮內照片' },
  SITE_SETTINGS: { 'servicesBanner.image': '服務項目頁橫幅照片' },
  SERVICE: { image: '服務照片' },
  EVENT: { cover: '封面圖片' },
  DEITY: { image: '照片' },
  PRIEST: { image: '肖像' },
}

const RICH_TEXT_FIELD_LABELS: Partial<Record<UsageKind, Record<string, string>>> = {
  HOME: { intro: '本宮簡介' },
  SERVICE: { intro: '服務介紹' },
  TEMPLE: { history: '沿革' },
  SITE_SETTINGS: { privacyNotice: '隱私告知' },
  EVENT: { description: '活動說明' },
  DEITY: { description: '介紹' },
  PRIEST: { bio: '經歷' },
}

/** 使用位置的欄位顯示名稱；不認得的路徑原樣顯示 */
export function describeUsageField(kind: UsageKind, fieldPath: string): string {
  if (fieldPath === 'seo.ogImage') return kind === 'SITE_SETTINGS' ? '預設分享圖（OG）' : '分享圖（OG）'
  const image = IMAGE_FIELD_LABELS[kind]?.[fieldPath]
  if (image) return image
  const box = kind === 'SERVICE' ? /^offerings\.items\.(\d+)\.image$/.exec(fieldPath) : null
  if (box) return `項目格子照片（第 ${Number(box[1]) + 1} 格）`
  const [root = '', ...rest] = fieldPath.split('.')
  const richText = RICH_TEXT_FIELD_LABELS[kind]?.[root]
  if (richText && rest.length > 0) return `${richText}（內文圖片）`
  return fieldPath
}

/** 標籤以頓號、逗號或換行分隔；去除空白與重複 */
export function parseTags(text: string): string[] {
  const result: string[] = []
  for (const raw of text.split(/[、,，\n]/)) {
    const tag = raw.trim()
    if (tag && !result.includes(tag)) result.push(tag)
  }
  return result
}
