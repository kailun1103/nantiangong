import { textLength, truncateText } from '../../../../lib/textLength'
import type { UsagePreview } from '../../media/MediaPicker'
import { CONTENT_LIMITS } from './limits'

/** 內容 payload 中的圖片引用（與 MediaPicker 的 MediaRef 相同形狀）；焦點為 0–1 的相對座標，zoom 為放大倍率（1–3） */
export interface ContentMediaRef {
  mediaId: string
  alt: string
  focalX: number
  focalY: number
  zoom: number
}

/** 圖片用途：決定選圖時的裁切預覽比例 */
export type MediaAspect = 'hero' | 'square' | 'portrait' | 'cover'

/**
 * 各用途在官網的實際裁切比例，讓選圖時的裁切預覽與官網一致。標籤顯示在窄欄內，保持簡短。
 * 須與公開頁元件的 aspect class 同步：Hero、Intro、EventRow／EventDetailView、ServiceDetailView、ServiceOfferings、ServicesHeader、AboutView、PriestFeature。
 */
export const USAGE_PREVIEWS = {
  // 各尺寸都是滿版照片，比例隨螢幕而變；取常見的手機直拿（9:16）、平板直拿（4:5）與桌面（16:9）
  homeHero: [
    { label: '手機', ratio: '9 / 16' },
    { label: '平板', ratio: '4 / 5' },
    { label: '桌面', ratio: '16 / 9' },
  ],
  homeInterior: [
    { label: '手機、平板', ratio: '4 / 3' },
    { label: '桌面', ratio: '4 / 5' },
  ],
  eventCover: [
    { label: '列表、手機', ratio: '16 / 10' },
    { label: '活動頁寬版', ratio: '21 / 9' },
  ],
  service: [
    { label: '手機、平板', ratio: '16 / 10' },
    { label: '桌面', ratio: '21 / 9' },
  ],
  serviceOffering: [{ label: '項目格子', ratio: '16 / 10' }],
  servicesBanner: [
    { label: '手機', ratio: '16 / 10' },
    { label: '電腦', ratio: '1.95 / 1' },
  ],
  temple: [{ label: '關於本宮', ratio: '4 / 3' }],
  // 關於頁在電腦上隨經歷長短拉高，取目前長度的比例
  priest: [
    { label: '首頁、手機', ratio: '4 / 5' },
    { label: '介紹頁電腦版', ratio: '2 / 3' },
  ],
  deityMain: [{ label: '主祀', ratio: '4 / 5' }],
  deityCompanion: [{ label: '陪祀', ratio: '4 / 5' }],
  deityGuardian: [{ label: '護法', ratio: '3 / 4' }],
  og: [{ label: '分享預覽', ratio: '1.91 / 1' }],
} as const satisfies Record<string, readonly UsagePreview[]>

/** 截斷到內容的替代文字上限（字數算法與後端 MaxLength 相同，見 lib/textLength）；未超過時回傳原物件 */
export function clampMediaAlt(ref: ContentMediaRef, max: number = CONTENT_LIMITS.imageAlt): ContentMediaRef {
  return textLength(ref.alt) > max ? { ...ref, alt: truncateText(ref.alt, max) } : ref
}
