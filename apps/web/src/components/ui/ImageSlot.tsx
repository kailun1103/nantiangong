import { useEffect, useRef, useState } from 'react'
import { toImageStyle, toSrcSet, isSafeImageUrl, type PublicImage } from '../../lib/public-content/image'

interface Props {
  /** 已發布的圖片；未提供時顯示佔位圖 */
  image?: PublicImage | null
  /** 圖片沒有 alt 或顯示佔位圖時使用的替代文字 */
  alt: string
  /** 佔位圖上顯示的內容說明，例如「宮廟外觀」 */
  label: string
  /** 外框尺寸與比例，例如 aspect-[4/3]；圖片以 object-cover 填滿並依焦點裁切 */
  className?: string
  /** 版面寬度提示，例如 (min-width: 1024px) 50vw, 100vw；瀏覽器依此從 srcset 選圖 */
  sizes?: string
  /** 首屏主圖（通常是 LCP）：不 lazy、fetchpriority=high、不淡入 */
  priority?: boolean
  /** 小尺寸時隱藏文字說明 */
  compact?: boolean
  /** 滑鼠移入時輕微放大（需搭配父層 group） */
  zoom?: boolean
}

/**
 * 照片區塊：已發布圖片以 srcset／sizes 輸出，依焦點設定 object-position、依放大倍率放大；
 * 沒有圖片顯示「照片待提供」，載入失敗顯示「照片暫時無法顯示」，不留下破圖。
 */
export default function ImageSlot({
  image,
  alt,
  label,
  className = 'aspect-[4/3]',
  sizes = '100vw',
  priority,
  compact,
  zoom,
}: Props) {
  const media = zoom ? 'zoom-media' : ''
  const [failed, setFailed] = useState(false)
  const [lastImage, setLastImage] = useState(image)
  const imgRef = useRef<HTMLImageElement>(null)

  // 換成另一張圖片時重設失敗狀態
  if (image !== lastImage) {
    setLastImage(image)
    setFailed(false)
  }

  // SSR 輸出的 <img> 可能在 hydration 前就已載入或失敗，掛載後補判一次
  useEffect(() => {
    const img = imgRef.current
    if (!img?.complete) return
    if (img.naturalWidth === 0) setFailed(true)
    else img.dataset.loaded = 'true'
  }, [image])

  const usable = image && isSafeImageUrl(image.src) ? image : null

  if (usable && !failed) {
    const srcSet = toSrcSet(usable)
    return (
      <div className={`relative overflow-hidden bg-paper-3 ${className}`}>
        <img
          ref={imgRef}
          src={usable.src}
          srcSet={srcSet || undefined}
          sizes={srcSet ? sizes : undefined}
          width={usable.width || undefined}
          height={usable.height || undefined}
          alt={usable.alt || alt}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding={priority ? 'auto' : 'async'}
          style={toImageStyle(usable)}
          // 首屏主圖（priority）下載完就直接顯示，不等 hydration 後的淡入；其餘圖片載入後淡入
          className={`${priority ? '' : 'img-fade '}absolute inset-0 h-full w-full object-cover ${media}`}
          onLoad={(e) => {
            e.currentTarget.dataset.loaded = 'true'
          }}
          onError={() => setFailed(true)}
        />
      </div>
    )
  }

  const status = usable ? '照片暫時無法顯示' : '照片待提供'
  return (
    <div className={`relative overflow-hidden bg-paper-3 ${className}`}>
      <div role="img" aria-label={`${alt}（${status}）`} className={`placeholder absolute inset-0 ${media}`}>
        {!compact && (
          // 字壓在有斜線的底色上：用 ink-soft、不加透明度，最不利處（斜線上）對比約 5.8:1，13px 字仍符合 4.5:1
          <span className="absolute bottom-5 left-5 flex flex-col text-[0.8125rem] leading-relaxed tracking-[0.12em] text-ink-soft">
            <span>{label}</span>
            <span>{status}</span>
          </span>
        )}
      </div>
    </div>
  )
}
