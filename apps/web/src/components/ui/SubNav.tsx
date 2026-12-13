import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

interface Props {
  items: { id: string; label: string }[]
}

/** 段落序號（裝飾用，讀屏軟體略過） */
const NUMERALS = ['壹', '貳', '參', '肆', '伍', '陸', '柒', '捌', '玖', '拾']

/** 頁內段落導覽：緊接在頁面標題下方，宋體加金色序號；捲動時固定在頁首下方並標示目前段落 */
export default function SubNav({ items }: Props) {
  const [active, setActive] = useState(items[0]?.id)

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActive(visible[0].target.id)
      },
      { rootMargin: '-30% 0px -60% 0px' },
    )
    items.forEach(({ id }) => {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [items])

  // 窄螢幕放不下全部段落時，橫向捲動讓目前段落置中，不會被擠出畫面
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const list = listRef.current
    const link = list?.querySelector<HTMLElement>('[aria-current]')
    if (!list || !link || list.scrollWidth <= list.clientWidth) return
    const listBox = list.getBoundingClientRect()
    const linkBox = link.getBoundingClientRect()
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    list.scrollBy({ left: linkBox.left - listBox.left - (listBox.width - linkBox.width) / 2, behavior: reduce ? 'auto' : 'smooth' })
  }, [active])

  /*
   * 點段落連結時由瀏覽器原生的錨點跳轉負責（網址、下一次 Tab 的起點、螢幕閱讀器游標都照原生行為），
   * 但 React Router 的 <ScrollRestoration /> 會在同一次跳轉裡以 window.scrollTo 還原「目前位置」：
   * 瀏覽器自己建立的錨點紀錄沒有 key（一律 "default"），第二次之後點段落連結，就被當成回到同一筆紀錄。
   * Safari（WebKit）的平滑捲動會被這次 scrollTo 中斷，畫面停在原地（Chromium 不會）。
   * 所以在 React Router 處理完這次跳轉之後（它在 layout effect 捲動，這裡是之後才執行的 effect），再捲到該段落一次；
   * 停點照樣由 scroll-margin-top 與 html 的 scroll-padding-top 決定，減少動態時立即跳到。
   */
  const location = useLocation()
  const clickedId = useRef<string | null>(null)
  useEffect(() => {
    const id = clickedId.current
    clickedId.current = null
    if (!id || location.hash !== `#${id}`) return
    document.getElementById(id)?.scrollIntoView()
  }, [location])

  return (
    <nav aria-label="本頁段落" className="subnav sticky z-30 border-b border-line bg-paper">
      <ul ref={listRef} className="wrap no-scrollbar flex gap-8 overflow-x-auto lg:gap-11">
        {items.map((item, index) => {
          const current = active === item.id
          return (
            <li key={item.id} className="shrink-0">
              <a
                href={`#${item.id}`}
                onClick={() => {
                  clickedId.current = item.id
                }}
                aria-current={current ? 'location' : undefined}
                className={`inline-flex min-h-12 items-center gap-2 border-b-2 font-serif font-medium tracking-[0.18em] transition-colors lg:text-[1.0625rem] ${
                  current ? 'border-vermilion text-vermilion' : 'border-transparent text-ink-soft hover:text-ink'
                }`}
              >
                <span aria-hidden="true" className={`text-sm font-semibold tracking-normal ${current ? '' : 'text-gold'}`}>
                  {NUMERALS[index]}
                </span>
                {item.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
