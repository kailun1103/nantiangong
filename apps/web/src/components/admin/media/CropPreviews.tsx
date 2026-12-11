import { cropFrames, cropImageStyle, type MediaAspect, type UsagePreview } from './mediaFormat'

interface Props {
  src: string
  focalX: number
  focalY: number
  /** 放大倍率；未傳為 1 */
  zoom?: number
  /** 目前用途；排在第一個並標示 */
  primary?: MediaAspect
  /** 此用途在官網的實際比例；有傳入時只顯示這些框 */
  usage?: readonly UsagePreview[]
  /** 改用固定欄數（例如窄欄內一欄一框）；未傳時依框數決定 */
  columnsClassName?: string
  className?: string
}

/** '4 / 3' → '4:3' */
function ratioLabel(css: string): string {
  return css
    .split('/')
    .map((part) => part.trim())
    .join(':')
}

// 框數不同時的欄數（Tailwind 需要完整的 class 名稱）
const COLUMNS: Record<number, string> = { 1: 'grid-cols-2', 2: 'grid-cols-2', 3: 'grid-cols-3' }

/** 依焦點與放大倍率顯示各比例的裁切結果（與官網 object-fit: cover＋object-position＋scale 相同） */
export default function CropPreviews({ src, focalX, focalY, zoom = 1, primary, usage, columnsClassName, className = '' }: Props) {
  const style = cropImageStyle({ focalX, focalY, zoom })
  const frames = cropFrames(primary, usage)
  const columns = columnsClassName ?? COLUMNS[frames.length] ?? 'grid-cols-2 sm:grid-cols-4'
  // 通用比例中才需要標出哪一個是此用途（此用途的實際比例全部都是）
  const mixed = frames.some((frame) => !frame.primary)
  return (
    <ul aria-label="裁切預覽" className={`grid items-end gap-3 ${columns} ${className}`}>
      {frames.map((frame) => (
        <li key={frame.key} className="min-w-0">
          <div className="overflow-hidden border border-line bg-paper-2" style={{ aspectRatio: frame.css }}>
            <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" style={style} />
          </div>
          <p className="mt-1 truncate text-sm text-ink-muted" title={`${frame.label} ${ratioLabel(frame.css)}`}>
            {frame.label}
            <span className="tabular-nums"> {ratioLabel(frame.css)}</span>
            {mixed && frame.primary && <span className="text-vermilion">（此用途）</span>}
          </p>
        </li>
      ))}
    </ul>
  )
}
