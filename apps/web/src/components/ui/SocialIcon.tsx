import type { SocialPlatform } from '../../lib/socialLinks'

interface Props {
  platform: SocialPlatform
  size?: number
  className?: string
}

/** Instagram、Facebook 的線條圖示；lucide 已不提供品牌圖示，這裡自備，格線與線寬比照 lucide。純裝飾，名稱由旁邊的文字說明 */
export default function SocialIcon({ platform, size = 18, className }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {platform === 'instagram' ? (
        <>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.5" cy="6.5" r="0.75" fill="currentColor" />
        </>
      ) : (
        <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
      )}
    </svg>
  )
}
