import { MessageCircle, Navigation, Phone } from 'lucide-react'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import NewWindowHint from './NewWindowHint'

interface Props {
  className?: string
}

/** 三個主要聯絡動作：LINE、電話、導航 */
export default function ContactActions({ className = '' }: Props) {
  const contact = useSiteInfo()
  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary w-full">
        <MessageCircle size={19} aria-hidden="true" />
        LINE 諮詢
        <NewWindowHint />
      </a>
      <a href={contact.phoneHref} className="btn btn-outline w-full">
        <Phone size={18} aria-hidden="true" />
        撥打電話
      </a>
      <a href={contact.mapsDirectionsUrl} target="_blank" rel="noopener noreferrer" className="btn btn-outline w-full">
        <Navigation size={18} aria-hidden="true" />
        開始導航
        <NewWindowHint />
      </a>
    </div>
  )
}
