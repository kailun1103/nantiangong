import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { clampFocal, formatFocal, ratioValue, visibleRegion, type CropFrame, type VisibleRegion } from './mediaFormat'

interface Props {
  src: string
  focalX: number
  focalY: number
  onChange: (next: { focalX: number; focalY: number }) => void
  disabled?: boolean
  /** 圖片的替代說明（給輔助科技理解目前編輯的是哪張圖） */
  imageLabel?: string
  /** 在原圖上框出各版面實際顯示的範圍（框外變暗）；未傳時不顯示 */
  frames?: readonly CropFrame[]
  /** 放大倍率，用於計算 frames 的範圍；未傳為 1 */
  zoom?: number
  /** 接在焦點滑桿後的其他控制項（例如放大倍率） */
  controls?: ReactNode
  /** 圖片的尺寸 class；預設最高 18rem（sm 以上 22rem） */
  imageClassName?: string
}

interface FrameBox {
  key: string
  label: string
  region: VisibleRegion
}

/**
 * 焦點編輯：在圖片上點選或拖曳設定焦點；鍵盤以「水平焦點」「垂直焦點」兩個滑桿（0–1）調整。
 * 焦點只影響裁切位置，不修改原圖。傳入 frames 時，在原圖上框出各版面會顯示的範圍。
 */
export default function FocalPointEditor({
  src,
  focalX,
  focalY,
  onChange,
  disabled = false,
  imageLabel = '',
  frames,
  zoom = 1,
  controls,
  imageClassName = 'max-h-[18rem] sm:max-h-[22rem]',
}: Props) {
  const imageRef = useRef<HTMLImageElement>(null)
  const draggingRef = useRef(false)
  const id = useId()
  // 原圖寬高比（由載入後的衍生圖取得，衍生圖與原圖同比例）
  const [imageRatio, setImageRatio] = useState<number | null>(null)

  function measure(image: HTMLImageElement) {
    if (image.naturalWidth > 0 && image.naturalHeight > 0) setImageRatio(image.naturalWidth / image.naturalHeight)
  }

  // 圖片可能在掛載前就已從快取載入完成，onLoad 不會再觸發
  useEffect(() => {
    const image = imageRef.current
    if (image?.complete) measure(image)
  }, [src])

  function updateFromPointer(event: PointerEvent<HTMLDivElement>) {
    const rect = imageRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return
    onChange({
      focalX: clampFocal((event.clientX - rect.left) / rect.width),
      focalY: clampFocal((event.clientY - rect.top) / rect.height),
    })
  }

  const boxes: FrameBox[] = []
  if (frames && imageRatio !== null) {
    for (const frame of frames) {
      const ratio = ratioValue(frame.css)
      const region = ratio === null ? null : visibleRegion(imageRatio, ratio, { focalX, focalY, zoom })
      if (region) boxes.push({ key: frame.key, label: frame.label, region })
    }
  }
  // SVG mask 的 id 不能含 useId 產生的冒號等字元
  const maskId = `crop-mask-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-center bg-paper-2 p-2">
        <div
          className={`relative inline-block touch-none select-none ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-crosshair'}`}
          onPointerDown={(event) => {
            if (disabled) return
            draggingRef.current = true
            event.currentTarget.setPointerCapture(event.pointerId)
            updateFromPointer(event)
          }}
          onPointerMove={(event) => {
            if (draggingRef.current && !disabled) updateFromPointer(event)
          }}
          onPointerUp={() => {
            draggingRef.current = false
          }}
          onPointerCancel={() => {
            draggingRef.current = false
          }}
        >
          <img
            ref={imageRef}
            src={src}
            alt={imageLabel ? `焦點設定：${imageLabel}` : ''}
            draggable={false}
            onLoad={(event) => measure(event.currentTarget)}
            className={`block max-w-full ${imageClassName}`}
          />
          {boxes.length > 0 && (
            <>
              {/* 各版面都看不到的部分變暗；每個版面的範圍以白框標示（第一個實線，其餘虛線） */}
              <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
                <defs>
                  <mask id={maskId}>
                    <rect width="100" height="100" fill="white" />
                    {boxes.map((box) => (
                      <rect key={box.key} {...svgRect(box.region)} fill="black" />
                    ))}
                  </mask>
                </defs>
                <rect width="100" height="100" fill="rgb(0 0 0 / 0.5)" mask={`url(#${maskId})`} />
                {boxes.map((box, index) => (
                  <rect
                    key={box.key}
                    {...svgRect(box.region)}
                    fill="none"
                    stroke="white"
                    strokeWidth={2}
                    strokeDasharray={index === 0 ? undefined : '6 4'}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </svg>
              {/* 標籤：第一個框放左上角、其餘放右下角，比例相近的框重疊時標籤不會疊在一起 */}
              {boxes.map((box, index) => (
                <span
                  key={box.key}
                  aria-hidden="true"
                  className={`pointer-events-none absolute bg-ink/70 px-1.5 py-0.5 text-xs leading-tight whitespace-nowrap text-white ${
                    index === 0 ? '' : '-translate-x-full -translate-y-full'
                  }`}
                  style={
                    index === 0
                      ? { left: `${box.region.left * 100}%`, top: `${box.region.top * 100}%` }
                      : { left: `${(box.region.left + box.region.width) * 100}%`, top: `${(box.region.top + box.region.height) * 100}%` }
                  }
                >
                  {box.label}
                </span>
              ))}
            </>
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_2px_rgb(178_58_46),0_2px_8px_rgb(0_0_0/0.4)]"
            style={{ left: `${clampFocal(focalX) * 100}%`, top: `${clampFocal(focalY) * 100}%` }}
          />
        </div>
      </div>
      <p className="text-sm text-ink-muted">
        點選或拖曳圖片設定焦點；裁切時會盡量保留焦點附近的畫面。
        {boxes.length > 0 && '白框內是官網各版面實際顯示的範圍。'}
      </p>
      <div className={`grid gap-4 ${controls ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <FocalSlider
          id={`${id}-x`}
          label="水平焦點"
          hint="0 為最左、1 為最右"
          value={focalX}
          disabled={disabled}
          onChange={(value) => onChange({ focalX: value, focalY })}
        />
        <FocalSlider
          id={`${id}-y`}
          label="垂直焦點"
          hint="0 為最上、1 為最下"
          value={focalY}
          disabled={disabled}
          onChange={(value) => onChange({ focalX, focalY: value })}
        />
        {controls}
      </div>
    </div>
  )
}

function svgRect(region: VisibleRegion) {
  return { x: region.left * 100, y: region.top * 100, width: region.width * 100, height: region.height * 100 }
}

function FocalSlider({
  id,
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  id: string
  label: string
  hint: string
  value: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <span className="text-sm text-ink-muted tabular-nums">{formatFocal(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={clampFocal(value)}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        aria-valuetext={formatFocal(value)}
        onChange={(event) => onChange(clampFocal(Number(event.target.value)))}
        className="mt-2 h-10 w-full accent-vermilion"
      />
      <p id={`${id}-hint`} className="text-sm text-ink-muted">
        {hint}
      </p>
    </div>
  )
}
