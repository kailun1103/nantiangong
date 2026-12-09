import { Link } from 'react-router'
import { useOptionalPublicSite } from '../../hooks/useSiteInfo'
import NewWindowHint from './NewWindowHint'

/**
 * 系統暫時失敗（API 失效、伺服器錯誤）：說明是暫時問題並提供重新整理，不偽裝成「沒有資料」。
 * 網站資料還取得到時（只有單頁內容失敗）附上已發布的聯絡方式；取不到時不顯示可能過期的電話。
 */
export default function TemporaryErrorContent() {
  const site = useOptionalPublicSite()
  const contact = site?.info

  return (
    <section className="wrap py-24 md:py-32">
      <h1 className="text-[clamp(2rem,5vw,3rem)] tracking-[0.12em]">暫時無法顯示這個頁面</h1>
      <p className="mt-5 max-w-[32em] text-lg text-ink-soft">
        網站系統暫時發生問題，請稍後重新整理再試。
        {contact && `如有急事，請透過官方 LINE 或電話（${contact.phoneDisplay}）與本宮聯繫。`}
      </p>
      <div className="mt-10 flex flex-wrap gap-4">
        <button type="button" onClick={() => window.location.reload()} className="btn btn-primary">
          重新整理
        </button>
        {contact && (
          <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-outline">
            LINE 諮詢
            <NewWindowHint />
          </a>
        )}
        <Link to="/" className="btn btn-outline">
          回到首頁
        </Link>
      </div>
    </section>
  )
}
