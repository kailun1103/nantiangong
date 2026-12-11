import { useId } from 'react'
import { RotateCcw } from 'lucide-react'
import CropPreviews from './CropPreviews'
import FocalPointEditor from './FocalPointEditor'
import { clampZoom, cropFrames, formatZoom, ZOOM_RANGE, type MediaAspect, type MediaDisplay, type UsagePreview } from './mediaFormat'

interface Props {
  src: string
  imageLabel?: string
  value: MediaDisplay
  onChange: (next: MediaDisplay) => void
  /** 還原成媒體庫的預設焦點、不放大 */
  onReset: () => void
  aspect?: MediaAspect
  previews?: readonly UsagePreview[]
}

/**
 * 圖片在此用途的顯示調整：在原圖上設定焦點（白框標出官網各版面的顯示範圍）、放大倍率，
 * 右側即時顯示官網各版面的實際裁切。版面框的比例由官網版面決定，這裡只調整框內顯示哪一部分。
 */
export default function MediaDisplayEditor({ src, imageLabel, value, onChange, onReset, aspect, previews }: Props) {
  const zoomId = useId()
  const previewTitleId = useId()
  // 原圖上只框出此用途的版面（通用比例不框，避免太雜）
  const frames = cropFrames(aspect, previews).filter((frame) => frame.primary)

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_14rem]">
      <FocalPointEditor
        src={src}
        imageLabel={imageLabel}
        focalX={value.focalX}
        focalY={value.focalY}
        zoom={value.zoom}
        frames={frames}
        imageClassName="max-h-[min(22rem,40dvh)]"
        onChange={(next) => onChange({ ...value, ...next })}
        controls={
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor={zoomId} className="font-medium">
                放大
              </label>
              <span className="text-sm text-ink-muted tabular-nums">{formatZoom(value.zoom)}</span>
            </div>
            <input
              id={zoomId}
              type="range"
              min={ZOOM_RANGE.min}
              max={ZOOM_RANGE.max}
              step={ZOOM_RANGE.step}
              value={clampZoom(value.zoom)}
              aria-describedby={`${zoomId}-hint`}
              aria-valuetext={formatZoom(value.zoom)}
              onChange={(event) => onChange({ ...value, zoom: clampZoom(Number(event.target.value)) })}
              className="mt-2 h-10 w-full accent-vermilion"
            />
            <p id={`${zoomId}-hint`} className="text-sm text-ink-muted">
              1 倍為填滿版面；放大只取焦點附近
            </p>
          </div>
        }
      />
      <section aria-labelledby={previewTitleId} className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <h3 id={previewTitleId} className="font-medium">
            官網顯示預覽
          </h3>
          <button type="button" onClick={onReset} className="inline-flex min-h-9 items-center gap-1 text-sm text-vermilion underline-offset-4 hover:underline">
            <RotateCcw size={14} aria-hidden="true" />
            還原
          </button>
        </div>
        <CropPreviews
          src={src}
          focalX={value.focalX}
          focalY={value.focalY}
          zoom={value.zoom}
          primary={aspect}
          usage={previews}
          columnsClassName="grid-cols-2 md:grid-cols-1"
          className="mt-2"
        />
      </section>
    </div>
  )
}
