import { useId } from 'react'
import type { SocialAccount } from '../../lib/public-content/types'
import { socialLinks } from '../../lib/socialLinks'
import NewWindowHint from './NewWindowHint'
import SocialIcon from './SocialIcon'

interface Props {
  instagram: SocialAccount[]
  facebook: SocialAccount[]
  /** 外層容器的版面（寬度與上下留白）；兩個平台都沒有帳號時整塊不輸出，留白也不會留下 */
  className?: string
}

/**
 * 法會活動頁的社群提醒：邀請訪客追蹤 Instagram／Facebook；帳號由後台網站設定管理。
 * 文案只邀請追蹤，不保證帳號會發布哪些內容（後台只填網址，內容未經宮方確認）。
 */
export default function SocialFollowBand({ instagram, facebook, className = '' }: Props) {
  const titleId = useId()
  const links = socialLinks(instagram, facebook)
  if (links.length === 0) return null
  const platforms = [instagram.length > 0 ? 'Instagram' : null, facebook.length > 0 ? 'Facebook' : null]
    .filter((name) => name !== null)
    .join(' 與 ')

  return (
    <div className={className}>
      <aside
        aria-labelledby={titleId}
        className="flex flex-col gap-6 border border-line bg-paper-2 px-5 py-8 sm:px-6 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-x-10 md:px-10"
      >
        <div className="min-w-0 md:flex-[1_1_24rem]">
          <h2 id={titleId} className="text-[clamp(1.25rem,2.4vw,1.5rem)] tracking-[0.1em]">
            在社群上找到我們
          </h2>
          <p className="mt-2 text-ink-soft">歡迎追蹤我們的 {platforms}。</p>
        </div>
        {/* 手機上按鈕與區塊同寬、上下排列；寬螢幕改為並排 */}
        <ul className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap">
          {links.map((link, index) => (
            <li key={`${link.platform}-${index}`} className="min-w-0 max-w-full">
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-line w-full px-5 sm:w-auto sm:max-w-full"
              >
                <SocialIcon platform={link.platform} className="shrink-0" />
                {/* 按鈕文字：「平台・說明」；同平台只有一個帳號又沒填說明時只寫平台名稱 */}
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {link.detail ? `${link.name}・${link.detail}` : link.name}
                </span>
                <NewWindowHint />
              </a>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  )
}
