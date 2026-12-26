import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { Menu, MessageCircle, X } from 'lucide-react'
import { navItems } from '../../data/site'
import { useOptionalPublicSite, useSiteInfo } from '../../hooks/useSiteInfo'
import { headerThemeStyle, resolveHeaderTheme } from '../../lib/headerTheme'
import BrandMark from './BrandMark'
import NewWindowHint from '../ui/NewWindowHint'

/* 捲動狀態：伺服器與 hydration 時一律視為未捲動，瀏覽器端再訂閱實際位置 */
function subscribeScroll(onChange: () => void) {
  window.addEventListener('scroll', onChange, { passive: true })
  return () => window.removeEventListener('scroll', onChange)
}
const readScrolled = () => window.scrollY > 8
const readServerScrolled = () => false

/**
 * 手機選單從頁首實際下緣展開：頁首上方可能還有其他固定列（後台草稿預覽的提示列），
 * 只用固定高度計算會讓選單蓋住頁首與關閉按鈕。
 */
function placeMenuBelowHeader(header: HTMLElement | null, menu: HTMLElement | null) {
  if (!header || !menu) return
  menu.style.setProperty('--mobile-menu-top', `${Math.round(header.getBoundingClientRect().bottom)}px`)
}

export default function Header() {
  const contact = useSiteInfo()
  // 後台設定的頂端列配色：在頂端列上覆寫全站顏色變數，裡面的印章、選單、按鈕一起換色；米白不覆寫
  const themeStyle = headerThemeStyle(resolveHeaderTheme(useOptionalPublicSite()?.headerTheme))
  const [open, setOpen] = useState(false)
  const headerRef = useRef<HTMLElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const scrolled = useSyncExternalStore(subscribeScroll, readScrolled, readServerScrolled)
  const { pathname } = useLocation()
  const [lastPath, setLastPath] = useState(pathname)

  // 換頁時（包含瀏覽器上一頁）關閉選單
  if (pathname !== lastPath) {
    setLastPath(pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    // 選單開啟時頁首以外的同層內容（跳至主要內容、main、頁尾、浮動 LINE 鈕）設為 inert，
    // Tab 只在頁首與選單之間移動；原本就 inert 的元素不動，關閉時也不會被誤解除
    const header = headerRef.current
    const background = Array.from(header?.parentElement?.children ?? []).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== header && !el.inert,
    )
    for (const el of background) el.inert = true
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      // 焦點回到選單按鈕，不留在被關掉的選單或背景
      toggleRef.current?.focus()
    }
    const desktop = window.matchMedia('(min-width: 1024px)')
    const onResize = () => {
      if (desktop.matches) setOpen(false)
    }
    // 開啟期間頁面不捲動，只有視窗大小改變（例如手機轉向）時頁首位置會變
    const onViewportResize = () => placeMenuBelowHeader(headerRef.current, menuRef.current)
    placeMenuBelowHeader(headerRef.current, menuRef.current)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', onViewportResize)
    desktop.addEventListener('change', onResize)
    return () => {
      document.body.style.overflow = previous
      for (const el of background) el.inert = false
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onViewportResize)
      desktop.removeEventListener('change', onResize)
    }
  }, [open])

  return (
    <header
      ref={headerRef}
      style={themeStyle}
      className={`site-header sticky z-40 border-b bg-paper text-ink transition-colors duration-300 ${
        scrolled || open ? 'border-line' : 'border-transparent'
      }`}
    >
      <div className="wrap flex h-16 items-center justify-between gap-6 lg:h-20">
        <Link to="/" className="shrink-0" onClick={() => setOpen(false)}>
          <BrandMark />
          <span className="sr-only">（回到首頁）</span>
        </Link>

        <nav aria-label="主要導覽" className="hidden lg:block">
          {/* 剛換成完整選單的寬度（64rem 起，還要扣掉捲軸）放不下 gap-8，字會折成兩行，先用較小的間距 */}
          <ul className="flex items-center gap-5 min-[70rem]:gap-8 xl:gap-10">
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
            <NewWindowHint />
          </a>
          <button
            ref={toggleRef}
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

      <div ref={menuRef} id="mobile-menu" className="mobile-menu lg:hidden" data-open={open} inert={!open}>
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
              <NewWindowHint />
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
