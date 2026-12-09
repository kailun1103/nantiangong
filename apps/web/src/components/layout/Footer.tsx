import { Link, useRouteLoaderData } from 'react-router'
import { FALLBACK, navItems } from '../../data/site'
import { usePublicSite } from '../../hooks/useSiteInfo'
import { taipeiToday } from '../../lib/date'
import { isRootLoaderData } from '../../lib/seo'
import BrandMark from './BrandMark'
import NewWindowHint from '../ui/NewWindowHint'

export default function Footer() {
  const { info, temple } = usePublicSite()
  // 年份取自伺服器產生頁面時的台北日期，hydration 時與 SSR 輸出一致；root 資料不存在時（預覽）才用當下時間
  const rootData = useRouteLoaderData('root')
  const year = (isRootLoaderData(rootData) ? rootData.today : taipeiToday()).slice(0, 4)
  const mainDeity = temple.mainDeity

  return (
    <footer className="border-t border-line bg-paper-2">
      <div className="wrap grid gap-12 py-16 md:grid-cols-2 lg:grid-cols-12 lg:gap-10 lg:py-20">
        <div className="lg:col-span-4">
          <BrandMark />
          <p className="mt-6 text-ink-soft">
            {mainDeity && (
              <>
                主祀{mainDeity.name}
                <br />
              </>
            )}
            {mainDeity?.ancestralTemple && (
              <>
                祖廟　{mainDeity.ancestralTemple}
                <br />
              </>
            )}
            {temple.lineage}
          </p>
        </div>

        <nav aria-label="頁尾導覽" className="lg:col-span-2">
          <h2 className="font-serif text-base tracking-[0.2em] text-ink-muted">網站導覽</h2>
          <ul className="mt-4 grid grid-cols-2 gap-x-6 md:grid-cols-1">
            {navItems.map((item) => (
              <li key={item.to}>
                <Link to={item.to} className="inline-flex min-h-10 items-center transition-colors hover:text-vermilion">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="lg:col-span-3">
          <h2 className="font-serif text-base tracking-[0.2em] text-ink-muted">聯絡資訊</h2>
          <ul className="mt-4 space-y-2">
            <li>{info.address}</li>
            <li>
              <span className="mr-3">電話</span>
              <a href={info.phoneHref} className="underline decoration-gold underline-offset-4 hover:text-vermilion">
                {info.phoneDisplay}
              </a>
            </li>
            <li>
              <a
                href={info.lineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-gold underline-offset-4 hover:text-vermilion"
              >
                官方 LINE
                <NewWindowHint />
              </a>
            </li>
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h2 className="font-serif text-base tracking-[0.2em] text-ink-muted">交通與時間</h2>
          {info.mrt && <p className="mt-4">{info.mrt}</p>}
          <p className="mt-3 text-ink-soft">{info.openingHours ?? `開放時間：${FALLBACK.visit}`}</p>
        </div>
      </div>

      <div className="border-t border-line">
        <div className="wrap flex flex-col gap-1 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] text-[0.9375rem] text-ink-muted md:flex-row md:justify-between md:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          <p>
            © {year} {info.templeName}
          </p>
          <p className="flex flex-wrap gap-x-5">
            <span>網站內容如有疑問，請洽本宮。</span>
            <Link to="/privacy" className="underline decoration-gold underline-offset-4 hover:text-vermilion">
              隱私權告知
            </Link>
          </p>
        </div>
      </div>
    </footer>
  )
}
