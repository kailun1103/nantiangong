import { useId, useRef, type PointerEvent } from 'react'
import { clampFocal, formatFocal } from './mediaFormat'

interface Props {
  src: string
  focalX: number
  focalY: number
  onChange: (next: { focalX: number; focalY: number }) => void
  disabled?: boolean
  /** 圖片的替代說明（給輔助科技理解目前編輯的是哪張圖） */
  imageLabel?: string
}

/**
 * 焦點編輯：在圖片上點選或拖曳設定焦點；鍵盤以「水平焦點」「垂直焦點」兩個滑桿（0–1）調整。
 * 焦點只影響裁切位置，不修改原圖。
 */
export default function FocalPointEditor({ src, focalX, focalY, onChange, disabled = false, imageLabel = '' }: Props) {
  const imageRef = useRef<HTMLImageElement>(null)
  const draggingRef = useRef(false)
  const id = useId()

  function updateFromPointer(event: PointerEvent<HTMLDivElement>) {
    const rect = imageRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || rect.height === 0) return
    onChange({
      focalX: clampFocal((event.clientX - rect.left) / rect.width),
      focalY: clampFocal((event.clientY - rect.top) / rect.height),
    })
  }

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
            className="block max-h-[18rem] max-w-full sm:max-h-[22rem]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_2px_rgb(178_58_46),0_2px_8px_rgb(0_0_0/0.4)]"
            style={{ left: `${clampFocal(focalX) * 100}%`, top: `${clampFocal(focalY) * 100}%` }}
          />
        </div>
      </div>
      <p className="text-sm text-ink-muted">點選或拖曳圖片設定焦點；裁切時會盡量保留焦點附近的畫面。</p>
      <div className="grid gap-4 sm:grid-cols-2">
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
      </div>
    </div>
  )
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
