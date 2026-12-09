import type { ReactNode } from 'react'
import { MessageCircle, Phone } from 'lucide-react'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import NewWindowHint from '../ui/NewWindowHint'

interface Props {
  title?: string
  children?: ReactNode
  /** plain：不加提示框外觀，按鈕上下排列（側欄用） */
  plain?: boolean
  className?: string
}

/** 人工聯繫入口：線上暫無時段、查詢失敗或送出後需要協助時使用 */
export default function ContactFallback({ title, children, plain = false, className = '' }: Props) {
  // 已發布的網站設定（電話、LINE），後台更新後下一次請求即生效
  const contact = useSiteInfo()
  return (
    <div className={`${plain ? '' : 'border-l-2 border-vermilion bg-paper-2 px-5 py-5 md:px-6'} ${className}`}>
      {title && <p className="font-medium text-ink">{title}</p>}
      {children && <div className={title ? 'mt-1 text-ink-soft' : 'text-ink-soft'}>{children}</div>}
      <div className={`flex flex-col gap-3 ${plain ? '' : 'sm:flex-row'} ${title || children ? 'mt-4' : ''}`}>
        <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
          <MessageCircle size={19} aria-hidden="true" />
          LINE 諮詢
          <NewWindowHint />
        </a>
        <a href={contact.phoneHref} className="btn btn-outline">
          <Phone size={18} aria-hidden="true" />
          撥打電話 {contact.phoneDisplay}
        </a>
      </div>
    </div>
  )
}
