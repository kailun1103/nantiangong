import { MessageCircle, Phone } from 'lucide-react'
import { contact } from '../../data/site'

export default function DoneScreen({ onRestart }: { onRestart: () => void }) {
  return (
    <div className="step-enter border-t-2 border-ink pt-8">
      <h2 className="font-serif text-[clamp(1.75rem,4vw,2.25rem)] tracking-[0.1em]">預約流程展示結束</h2>
      <p className="mt-5 max-w-[32em] text-lg leading-relaxed">
        您已完成預約流程展示。本次資料並未送出，亦未成立正式預約。如需預約服務，請透過官方 LINE 或電話與本宮聯繫。
      </p>
      <div className="mt-10 flex flex-col gap-3 sm:flex-row">
        <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
          <MessageCircle size={19} aria-hidden="true" />
          LINE 諮詢
        </a>
        <a href={contact.phoneHref} className="btn btn-outline">
          <Phone size={18} aria-hidden="true" />
          撥打電話 {contact.phoneDisplay}
        </a>
      </div>
      <button type="button" onClick={onRestart} className="text-link mt-8">
        重新操作一次
      </button>
    </div>
  )
}
