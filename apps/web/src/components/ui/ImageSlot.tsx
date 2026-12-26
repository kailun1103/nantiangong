import { useEffect, useRef, useState } from 'react'
import { preload } from 'react-dom'
import {
  hasHeroVariant,
  isSafeImageUrl,
  toImageStyle,
  toPlaceholderStyle,
  toSrcSet,
  toWideAvifSrcSet,
  toWideSrcSet,
  withoutHeroVariants,
  type PublicImage,
} from '../../lib/public-content/image'

/** 寬版面改用 4:3 高解析橫幅的條件與顯示寬度（見 Props.wide） */
export interface WideSource {
  /** 單一媒體查詢（不可用逗號分隔多個）；成立時版面框寬高比一定 ≥ 4:3 */
  media: string
  /** 此時照片的顯示寬度，例如 100vw */
  sizes: string
}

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
  /**
   * 寬版面改用 image.wideSrcSet（首頁主視覺從原檔裁出的 4:3 高解析橫幅）：輸出 <picture>，
   * media 成立時由 <source> 挑橫幅，否則照舊由 <img> 的 srcset 挑整張圖。圖片沒有 wideSrcSet 時只輸出 <img>
   */
  wide?: WideSource
}

/** <img> 是否正在用首頁主視覺的高解析版：放在 <picture> 裡（4:3 橫幅），或 srcset 含高解析整張圖 hero-full-* */
function usesHeroVariants(img: HTMLImageElement): boolean {
  return img.parentElement?.tagName === 'PICTURE' || hasHeroVariant(img.getAttribute('srcset') ?? '')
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
  wide,
}: Props) {
  const media = zoom ? 'zoom-media' : ''
  const [failed, setFailed] = useState(false)
  /*
   * 首頁主視覺的高解析版（hero-*，2–4 MB）載入失敗（例如還沒產生完、預覽站的 Worker 送不出大檔）：
   * 瀏覽器不會自己改挑 srcset 裡的其他圖，所以拿掉 <source> 與 hero-full-*，只用一般衍生圖 w400…w2400 再試一次；
   * 只退一次，一般衍生圖也失敗才顯示「照片暫時無法顯示」
   */
  const [heroFailed, setHeroFailed] = useState(false)
  const [lastImage, setLastImage] = useState(image)
  const imgRef = useRef<HTMLImageElement>(null)

  // 換成另一張圖片時重設失敗狀態
  if (image !== lastImage) {
    setLastImage(image)
    setFailed(false)
    setHeroFailed(false)
  }

  // SSR 輸出的 <img> 可能在 hydration 前就已載入或失敗，掛載後補判一次
  useEffect(() => {
    const img = imgRef.current
    if (!img?.complete) return
    if (img.naturalWidth === 0) {
      if (usesHeroVariants(img)) setHeroFailed(true)
      else setFailed(true)
    } else img.dataset.loaded = 'true'
  }, [image])

  const usable = image && isSafeImageUrl(image.src) ? image : null

  if (usable && !failed) {
    const srcSet = toSrcSet(heroFailed ? withoutHeroVariants(usable) : usable)
    const wideSrcSet = wide && !heroFailed ? toWideSrcSet(usable) : ''
    const avifSrcSet = wide && !heroFailed ? toWideAvifSrcSet(usable) : ''
    // 瀏覽器依序挑第一個可用的 <source>：AVIF 在前，不支援時用 WebP
    const sources = wide
      ? [
          { type: 'image/avif', srcSet: avifSrcSet },
          { type: undefined, srcSet: wideSrcSet },
        ]
          .filter((item) => item.srcSet)
          .map((item) => ({ ...item, media: wide.media, sizes: wide.sizes }))
      : []
    const source = sources[0]
    const placeholder = toPlaceholderStyle(usable)
    if (source && priority) {
      // React 只會替單獨的 <img> 自動加上預先載入，<picture> 裡的不會；依版面各預先載入一組，與 <source>／<img> 挑到的圖相同
      // 只預先載入第一種格式，支援 AVIF 的瀏覽器才不會連 WebP 也下載；不支援的會依 type 略過
      preload(usable.src, {
        as: 'image',
        type: source.type,
        imageSrcSet: source.srcSet,
        imageSizes: source.sizes,
        media: source.media,
        fetchPriority: 'high',
      })
      preload(usable.src, {
        as: 'image',
        imageSrcSet: srcSet || undefined,
        imageSizes: srcSet ? sizes : undefined,
        media: `not all and ${source.media}`,
        fetchPriority: 'high',
      })
    }
    const img = (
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
        onError={(e) => {
          if (usesHeroVariants(e.currentTarget)) setHeroFailed(true)
          else setFailed(true)
        }}
      />
    )
    return (
      <div className={`relative overflow-hidden bg-paper-3 ${className}`}>
        {placeholder && <div aria-hidden="true" data-placeholder className="absolute inset-0" style={placeholder} />}
        {source ? (
          <picture>
            {sources.map((item) => (
              <source key={item.type ?? 'webp'} type={item.type} media={item.media} srcSet={item.srcSet} sizes={item.sizes} />
            ))}
            {img}
          </picture>
        ) : (
          img
        )}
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
