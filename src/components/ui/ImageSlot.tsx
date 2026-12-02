interface Props {
  /** 照片路徑；未提供時顯示佔位圖 */
  src?: string
  alt: string
  /** 佔位圖上顯示的內容說明，例如「宮廟外觀」 */
  label: string
  /** 外框尺寸與比例，例如 aspect-[4/3] */
  className?: string
  priority?: boolean
  /** 小尺寸時隱藏文字說明 */
  compact?: boolean
  /** 滑鼠移入時輕微放大（需搭配父層 group） */
  zoom?: boolean
}

/** 照片區塊：之後只要在資料中填入 src 即可替換成正式照片 */
export default function ImageSlot({ src, alt, label, className = 'aspect-[4/3]', priority, compact, zoom }: Props) {
  const media = zoom ? 'zoom-media' : ''
  return (
    <div className={`relative overflow-hidden bg-paper-3 ${className}`}>
      {src ? (
        <img
          src={src}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          className={`img-fade absolute inset-0 h-full w-full object-cover ${media}`}
          ref={(img) => {
            if (img?.complete) img.dataset.loaded = 'true'
          }}
          onLoad={(e) => {
            e.currentTarget.dataset.loaded = 'true'
          }}
        />
      ) : (
        <div role="img" aria-label={`${alt}（照片待提供）`} className={`placeholder absolute inset-0 ${media}`}>
          {!compact && (
            <span className="absolute bottom-5 left-5 flex flex-col text-[0.8125rem] leading-relaxed tracking-[0.12em] text-ink-muted">
              <span>{label}</span>
              <span className="opacity-80">照片待提供</span>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
