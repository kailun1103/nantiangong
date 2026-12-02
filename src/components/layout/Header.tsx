import { useEffect, useState, type CSSProperties } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { Menu, MessageCircle, X } from 'lucide-react'
import { contact, navItems } from '../../data/site'
import BrandMark from './BrandMark'

export default function Header() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(() => window.scrollY > 8)
  const { pathname } = useLocation()
  const [lastPath, setLastPath] = useState(pathname)

  // 換頁時（包含瀏覽器上一頁）關閉選單
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    const desktop = window.matchMedia('(min-width: 1024px)')
    const onResize = () => {
      if (desktop.matches) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    desktop.addEventListener('change', onResize)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKey)
      desktop.removeEventListener('change', onResize)
    }
  }, [open])

  return (
    <header
      className={`site-header sticky top-0 z-40 border-b bg-paper transition-colors duration-300 ${
        scrolled || open ? 'border-line' : 'border-transparent'
      }`}
    >
      <div className="wrap flex h-16 items-center justify-between gap-6 lg:h-20">
        <Link to="/" className="shrink-0" onClick={() => setOpen(false)}>
          <BrandMark />
          <span className="sr-only">（回到首頁）</span>
        </Link>

        <nav aria-label="主要導覽" className="hidden lg:block">
          <ul className="flex items-center gap-8 xl:gap-10">
            {navItems.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.to === '/'} className="nav-link">
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={contact.lineUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-line hidden min-h-11 px-5 md:inline-flex"
          >
            <MessageCircle size={18} aria-hidden="true" />
            LINE 諮詢
          </a>
          <button
            type="button"
            className="-mr-2 inline-flex size-12 items-center justify-center lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? '關閉選單' : '開啟選單'}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X size={26} strokeWidth={1.5} aria-hidden="true" /> : <Menu size={26} strokeWidth={1.5} aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div id="mobile-menu" className="mobile-menu lg:hidden" data-open={open} inert={!open}>
        <nav aria-label="行動版導覽" className="wrap flex h-full flex-col overflow-y-auto pt-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]">
          <ul>
            {navItems.map((item, i) => (
              <li key={item.to} className="menu-item border-b border-line" style={{ '--i': i } as CSSProperties}>
                <NavLink
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setOpen(false)}
                  className="mobile-link flex min-h-16 items-center font-serif text-2xl tracking-[0.16em]"
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="mt-auto flex flex-col gap-3 pt-10">
            <a href={contact.lineUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary w-full">
              <MessageCircle size={19} aria-hidden="true" />
              LINE 諮詢
            </a>
            <a href={contact.phoneHref} className="btn btn-outline w-full">
              撥打電話 {contact.phoneDisplay}
            </a>
            <p className="pt-2 text-[0.9375rem] text-ink-muted">{contact.address}</p>
          </div>
        </nav>
      </div>
    </header>
  )
}
