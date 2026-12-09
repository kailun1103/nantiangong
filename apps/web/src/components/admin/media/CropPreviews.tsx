import { cropFrames, focalToObjectPosition, type MediaAspect, type UsagePreview } from './mediaFormat'

interface Props {
  src: string
  focalX: number
  focalY: number
  /** 目前用途；排在第一個並標示 */
  primary?: MediaAspect
  /** 此用途在官網的實際比例；有傳入時只顯示這些框 */
  usage?: readonly UsagePreview[]
  className?: string
}

// 框數不同時的欄數（Tailwind 需要完整的 class 名稱）
const COLUMNS: Record<number, string> = { 1: 'grid-cols-2', 2: 'grid-cols-2', 3: 'grid-cols-3' }

/** 依焦點顯示各比例的裁切結果（與官網 object-fit: cover＋object-position 相同） */
export default function CropPreviews({ src, focalX, focalY, primary, usage, className = '' }: Props) {
  const position = focalToObjectPosition(focalX, focalY)
  const frames = cropFrames(primary, usage)
  const columns = COLUMNS[frames.length] ?? 'grid-cols-2 sm:grid-cols-4'
  return (
    <ul aria-label="裁切預覽" className={`grid items-end gap-3 ${columns} ${className}`}>
      {frames.map((frame) => (
        <li key={frame.key} className="min-w-0">
          <div className="overflow-hidden border border-line bg-paper-2" style={{ aspectRatio: frame.css }}>
            <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" style={{ objectPosition: position }} />
          </div>
          <p className="mt-1 truncate text-sm text-ink-muted" title={frame.label}>
            {frame.label}
            {frame.primary && <span className="text-vermilion">（此用途）</span>}
          </p>
        </li>
      ))}
    </ul>
  )
}
