import { isSafeImageUrl } from '../../lib/public-content/image'
import type { DeityView } from '../../lib/public-content/types'
import ImageSlot from './ImageSlot'

interface Props {
  /** slug 作為觸發按鈕的 data-deity-trigger，name 用於按鈕名稱與佔位圖說明 */
  deity: DeityView
  /** 照片替代文字，預設為神明名稱 */
  alt?: string
  /** 外框尺寸與比例，原樣傳給 ImageSlot，例如 aspect-[4/5] */
  className?: string
  /** 版面寬度提示，原樣傳給 ImageSlot */
  sizes: string
  /** 小尺寸：佔位圖不顯示文字 */
  compact?: boolean
  /** 點擊照片時呼叫（開啟懸浮視窗） */
  onOpen: () => void
}

/**
 * 神明照片：有照片時可點擊放大檢視。滑鼠移入或鍵盤聚焦時照片微放大；
 * 游標用一般的手指，不用放大鏡游標，也不疊放大鏡圖示（使用者決定）。
 * 按鈕疊在照片上而不是包住照片，避免 button 裡放 div（HTML 不允許）。
 * 沒有可用照片時只顯示佔位圖，不可點。
 */
export default function DeityPhotoButton({ deity, alt = deity.name, className, sizes, compact, onOpen }: Props) {
  const image = deity.image && isSafeImageUrl(deity.image.src) ? deity.image : null

  if (!image) {
    return <ImageSlot image={null} label={deity.name} alt={alt} className={className} sizes={sizes} compact={compact} />
  }

  return (
    <div className="group relative">
      <ImageSlot image={image} label={deity.name} alt={alt} className={className} sizes={sizes} compact={compact} zoom />
      {/* 外框沿用全站 :focus-visible（朱紅、往外 3px），照片外圍沒有裁切，聚焦框完整可見 */}
      <button
        type="button"
        data-deity-trigger={deity.slug}
        aria-haspopup="dialog"
        onClick={onOpen}
        className="absolute inset-0 size-full cursor-pointer [-webkit-tap-highlight-color:transparent]"
      >
        <span className="sr-only">{`放大檢視${deity.name}照片`}</span>
      </button>
    </div>
  )
}
