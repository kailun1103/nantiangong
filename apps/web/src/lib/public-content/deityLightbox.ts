import { isSafeImageUrl, type PublicImage } from './image'
import type { DeityView } from './types'

/*
 * 神明照片懸浮視窗（DeityLightbox）的資料與切換規則：
 * 可切換的神明清單、循環切換、手機左右滑動的判斷。純函式，元件與單元測試共用。
 */

/** 懸浮視窗只顯示有可用照片的神明 */
export type LightboxDeity = DeityView & { image: PublicImage }

/** 手指水平移動至少這麼多（px）才算滑動，輕點或手指微晃不會誤切換 */
const SWIPE_THRESHOLD = 50

/** 可在視窗內切換的神明：只留有站內照片的（沒有照片、外部網址點開也只會是空白），保持原順序 */
export function lightboxDeities(deities: readonly DeityView[]): LightboxDeity[] {
  return deities.filter((deity): deity is LightboxDeity => Boolean(deity.image && isSafeImageUrl(deity.image.src)))
}

/** 上一位／下一位的位置；頭尾相接循環，只有一位（或沒有）時不動 */
export function stepIndex(current: number, delta: -1 | 1, length: number): number {
  if (length <= 1) return current
  return (((current + delta) % length) + length) % length
}

/**
 * 手機滑動的方向：水平距離夠長、且比垂直距離大才算（斜向或上下捲動不切換）。
 * 往左滑（dx < 0）看下一位，往右滑看上一位，和翻頁的手勢一致。
 */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0
  if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) <= Math.abs(dy)) return 0
  return dx < 0 ? 1 : -1
}
