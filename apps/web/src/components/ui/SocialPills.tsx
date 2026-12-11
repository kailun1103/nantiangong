import { MessageCircle } from 'lucide-react'
import type { SocialAccount } from '../../lib/public-content/types'
import { socialLinks } from '../../lib/socialLinks'
import NewWindowHint from './NewWindowHint'
import SocialIcon from './SocialIcon'

interface Props {
  instagram: SocialAccount[]
  facebook: SocialAccount[]
  lineUrl: string
  className?: string
}

/** 圓角按鈕（觸控高度 44px） */
const PILL =
  'inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border border-line-strong px-4 py-1.5 text-[0.9375rem] leading-snug transition-colors hover:border-vermilion hover:text-vermilion'

/**
 * Instagram、Facebook 與官方 LINE 的一排圓角按鈕，社群排在 LINE 左邊；頁尾、首頁聯絡區塊與聯絡頁共用。
 * 按鈕顯示圖示＋說明（例如「南天宮」），平台名稱留給螢幕閱讀器；帳號依後台網站設定。
 */
export default function SocialPills({ instagram, facebook, lineUrl, className = '' }: Props) {
  return (
    <ul aria-label="社群與官方 LINE" className={`flex flex-wrap gap-2 ${className}`}>
      {socialLinks(instagram, facebook).map((link, index) => (
        <li key={`${link.platform}-${index}`} className="max-w-full">
          <a href={link.url} target="_blank" rel="noopener noreferrer" className={PILL}>
            <SocialIcon platform={link.platform} className="shrink-0" />
            {link.detail ? (
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="sr-only">{link.name} </span>
                {link.detail}
              </span>
            ) : (
              link.name
            )}
            <NewWindowHint />
          </a>
        </li>
      ))}
      <li>
        <a href={lineUrl} target="_blank" rel="noopener noreferrer" className={PILL}>
          <MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
          官方 LINE
          <NewWindowHint />
        </a>
      </li>
    </ul>
  )
}
