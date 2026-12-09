import { useLocation } from 'react-router'
import { MessageCircle } from 'lucide-react'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import NewWindowHint from '../ui/NewWindowHint'

/** 手機版固定的 LINE 諮詢入口；預約頁已有明顯入口，為避免遮住表單按鈕而隱藏 */
export default function FloatingLine() {
  const { pathname } = useLocation()
  const { lineUrl } = useSiteInfo()
  if (pathname.startsWith('/appointment')) return null

  return (
    <a
      href={lineUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="floating-line btn btn-primary min-h-12 px-4 md:hidden"
    >
      <MessageCircle size={19} aria-hidden="true" />
      LINE 諮詢
      <NewWindowHint />
    </a>
  )
}
