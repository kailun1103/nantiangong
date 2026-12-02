import { Link } from 'react-router'
import { FALLBACK, contact, navItems, temple } from '../../data/site'
import BrandMark from './BrandMark'

export default function Footer() {
  const year = new Date().getFullYear()

  return (
    <footer className="border-t border-line bg-paper-2">
      <div className="wrap grid gap-12 py-16 md:grid-cols-2 lg:grid-cols-12 lg:gap-10 lg:py-20">
        <div className="lg:col-span-4">
          <BrandMark />
          <p className="mt-6 text-ink-soft">
            主祀文衡聖帝
            <br />
            祖廟　台南漚汪文衡殿
            <br />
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
            <li>{contact.address}</li>
            <li>
              <span className="mr-3">電話</span>
              <a href={contact.phoneHref} className="underline decoration-gold underline-offset-4 hover:text-vermilion">
                {contact.phoneDisplay}
              </a>
            </li>
            <li>
              <a
                href={contact.lineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-gold underline-offset-4 hover:text-vermilion"
              >
                官方 LINE
              </a>
            </li>
          </ul>
        </div>

        <div className="lg:col-span-3">
          <h2 className="font-serif text-base tracking-[0.2em] text-ink-muted">交通與時間</h2>
          <p className="mt-4">{contact.mrt}</p>
          <p className="mt-3 text-ink-soft">{contact.openingHours ?? `開放時間：${FALLBACK.visit}`}</p>
        </div>
      </div>

      <div className="border-t border-line">
        <div className="wrap flex flex-col gap-1 pt-6 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] text-[0.9375rem] text-ink-muted md:flex-row md:justify-between md:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          <p>
            © {year} {temple.name}
          </p>
          <p>網站內容如有疑問，請洽本宮。</p>
        </div>
      </div>
    </footer>
  )
}
