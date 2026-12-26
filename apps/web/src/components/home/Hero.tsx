import { Fragment, useRef, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import { delay } from '../../lib/motion'
import { toPhrases } from '../../lib/phrases'
import type { HomeCta, HomeView } from '../../lib/public-content/types'
import { toSafeLink } from '../../lib/rich-text/links'
import ImageSlot from '../ui/ImageSlot'
import Seal from '../ui/Seal'
import NewWindowHint from '../ui/NewWindowHint'
import { heroSizes, heroWideSource } from './heroImage'

/** 標語保留作者輸入的換行 */
function Lines({ text }: { text: string }) {
  const lines = text.split(/\r?\n/)
  return lines.map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {line}
    </Fragment>
  ))
}

/** 說明文字只在句讀後換行（不會斷成「命盤論／事」）；單一短句比一行長時仍在句內換行 */
function Phrases({ text }: { text: string }) {
  return toPhrases(text).map((phrase, index) => (
    <span key={index} className="inline-block">
      {phrase}
    </span>
  ))
}

/** 主要行動按鈕：只在後台「首頁設定」填了主要按鈕時顯示（站內路徑、電話或 https） */
function PrimaryCta({ cta }: { cta: HomeCta }) {
  const link = toSafeLink(cta.href)
  if (!link) return null
  if (!link.external && link.href.startsWith('/')) {
    return (
      <Link to={link.href} className="btn btn-primary">
        {cta.label}
      </Link>
    )
  }
  return (
    <a href={link.href} {...(link.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="btn btn-primary">
      {cta.label}
      {link.external && <NewWindowHint />}
    </a>
  )
}

/**
 * 往下提示：滿版照片佔滿第一屏時，讓訪客知道下面還有內容；點一下捲到下一段（停在固定頁首下方）。
 * 樣式為「往下滑」加金色細圓框，框內箭頭輕輕上下、外圈像水波慢慢擴散（動畫見 index.css 的 .hero-cue）。
 * 平板以上放在底部正中間；手機右下角有固定的 LINE 按鈕，改放左下角，與上方文字對齊（在按鈕列下方的留白裡）。
 */
function ScrollCue({ section }: { section: RefObject<HTMLElement | null> }) {
  const scrollPast = () => {
    const hero = section.current
    if (!hero) return
    const header = document.querySelector<HTMLElement>('.site-header')
    const headerBottom = header ? header.getBoundingClientRect().bottom : 0
    window.scrollTo({ top: hero.getBoundingClientRect().bottom + window.scrollY - headerBottom })
  }
  return (
    <button
      type="button"
      onClick={scrollPast}
      aria-label="往下滑，看更多內容"
      className="hero-cue hero-rise absolute bottom-[calc(0.5rem+env(safe-area-inset-bottom,0px))] left-5 z-20 flex flex-col items-center gap-2.5 md:bottom-5 md:left-1/2 md:-translate-x-1/2 md:gap-3"
      style={delay(1200)}
    >
      <span className="hero-cue-text">往下滑</span>
      <span aria-hidden="true" className="hero-cue-ring">
        <svg viewBox="0 0 26 14">
          <path d="M3 3l10 8 10-8" />
        </svg>
      </span>
    </button>
  )
}

/** 兩種版面的 class；內容相同，只有排法不同 */
const LAYOUT = {
  // 有照片：各尺寸都是照片滿版打底，象牙白字直書宮名在右上，標語、說明與連結在左下（壓在深色漸層上）；
  // 宮名左側以細金線隔開副標，桌機副標下方落款宮名印。字級與顏色的變數見 index.css 的 .hero-full
  full: {
    section: 'hero-full relative isolate flex flex-col',
    grid: 'flex flex-1 flex-col',
    copy: 'relative z-10 flex flex-1 flex-col text-(color:--hero-ivory)',
    head: 'hero-head wrap flex items-end justify-end gap-4 pt-8 md:pt-12 lg:pt-14',
    title: 'gap-3 lg:gap-4.5',
    name: 'text-(length:--hero-name)',
    // 副標隨宮名縮放：矮螢幕上「副標＋印章」仍不超過宮名的高度
    sub: 'text-[length:clamp(1rem,calc(var(--hero-name)*0.232),1.3125rem)] tracking-[0.3em] text-(color:--hero-gold)',
    // 手機下方留白要放得下左下角的往下提示（約 4.7rem 高），也避開右下角固定的 LINE 按鈕（離底 1rem、高 3rem）；
    // 平板以上提示在正中間、沒有 LINE 按鈕，留白照一般間距
    body: 'hero-scrim mt-auto pt-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-14 lg:pb-16',
    rule: 'hero-rise mb-5 block h-px w-10 bg-gold lg:mb-6 lg:w-12',
    tagline: 'hero-tagline text-[clamp(1.375rem,3.8vw,1.875rem)] leading-[1.75] tracking-[0.14em]',
    lead: 'hero-lead mt-3 max-w-[34rem] text-pretty tracking-[0.06em] text-(color:--hero-ivory-soft) lg:mt-4',
    cta: 'mt-6 lg:mt-8',
    link: 'tracking-[0.16em] text-(color:--hero-ivory)',
    media: 'absolute inset-0 -z-10 overflow-hidden',
    frame: 'h-full',
    image: 'h-full',
  },
  // 尚無照片：手機宮名置中在上、金線、文字置中、「照片待提供」佔位圖在下；桌機佔位圖在左、宮名與文字在右欄
  plain: {
    section: 'wrap pt-8 pb-16 md:pt-12 lg:pt-14 lg:pb-28',
    grid: 'grid gap-10 lg:grid-cols-12 lg:gap-14',
    copy: 'flex flex-col items-center text-center lg:order-2 lg:col-span-4 lg:items-start lg:text-left',
    head: 'flex shrink-0 items-end gap-4',
    title: 'gap-3 lg:gap-4',
    name: 'text-[clamp(2.75rem,10vw,5.75rem)]',
    sub: 'text-[clamp(1.0625rem,2.8vw,1.375rem)] tracking-[0.32em] text-ink-soft',
    body: 'max-w-[22rem] lg:mt-10 lg:max-w-none',
    rule: 'hero-rise my-7 block h-px w-12 bg-gold lg:hidden',
    tagline: 'text-[clamp(1.25rem,3.6vw,1.625rem)] leading-relaxed tracking-[0.08em]',
    lead: 'mt-4 text-balance text-ink-soft lg:text-pretty',
    cta: 'mt-6 justify-center lg:mt-10 lg:justify-start',
    link: '',
    media: '-mx-5 overflow-hidden md:mx-0 lg:order-1 lg:col-span-8',
    frame: '',
    image: 'aspect-[4/3] lg:aspect-[5/4]',
  },
} as const

/**
 * 主視覺：宮名直書如匾額。
 * 有照片：照片滿版填滿第一屏（扣掉頁首），四周壓暗、神像維持亮；宮名直書在右上（桌機副標下方落款宮名印），標語、說明與連結在左下。
 * 尚無照片：維持紙色底，讓「照片待提供」佔位圖照常顯示（白字壓在淺色佔位圖上會看不清楚）。
 */
export default function Hero({ home }: { home: HomeView }) {
  const site = useSiteInfo()
  const sectionRef = useRef<HTMLElement>(null)
  const full = Boolean(home.heroImage)
  const layout = full ? LAYOUT.full : LAYOUT.plain

  const subName = site.subName && <span className={`vertical leading-none font-medium ${layout.sub}`}>{site.subName}</span>
  const rule = <span aria-hidden="true" className={layout.rule} style={delay(600)} />
  const text: ReactNode = (
    <>
      {full && rule}
      {home.tagline && (
        <p className={`hero-rise font-serif ${layout.tagline}`} style={delay(700)}>
          <Lines text={home.tagline} />
        </p>
      )}
      {home.lead && (
        <p className={`hero-rise ${layout.lead}`} style={delay(820)}>
          <Phrases text={home.lead} />
        </p>
      )}
      <div className={`hero-rise flex flex-wrap items-center gap-x-8 gap-y-3 ${layout.cta}`} style={delay(940)}>
        {home.primaryCta && <PrimaryCta cta={home.primaryCta} />}
        <Link to="/services" className={`text-link ${layout.link}`}>
          服務項目
        </Link>
      </div>
    </>
  )

  return (
    <section ref={sectionRef} aria-labelledby="hero-title" className={layout.section}>
      <div className={layout.grid}>
        <div className={layout.copy}>
          <div className={layout.head}>
            {!full && <Seal className="hero-rise hidden size-14 p-1.5 text-lg lg:grid" />}
            <h1 id="hero-title" className={`hero-ink flex flex-row-reverse items-start font-serif ${layout.title}`} style={delay(100)}>
              <span className={`vertical ${layout.name} leading-none font-semibold tracking-[0.16em]`}>{site.shortName || site.templeName}</span>
              {full ? (
                // 沒有副標時手機這一欄是空的（印章只在桌機），整欄連同金線一起不顯示
                <span className={`hero-side flex-col items-center justify-between self-stretch ${subName ? 'flex' : 'hidden lg:flex'}`}>
                  {subName}
                  <Seal className="hidden lg:grid" />
                </span>
              ) : (
                subName
              )}
            </h1>
          </div>

          {!full && rule}

          <div className={layout.body}>{full ? <div className="wrap">{text}</div> : text}</div>
        </div>

        <div className={layout.media}>
          <div className={`hero-image ${layout.frame}`}>
            <ImageSlot
              image={home.heroImage}
              label="宮廟外觀"
              alt={`${site.templeName}外觀`}
              sizes={heroSizes(home.heroImage)}
              // 寬螢幕改用從原檔裁出的 4:3 高解析橫幅（有產生時）；手機、直拿的平板照舊用整張圖
              wide={heroWideSource(home.heroImage)}
              className={layout.image}
              priority
            />
          </div>
          {full && <div aria-hidden="true" className="hero-vignette pointer-events-none absolute inset-0" />}
          {full && <div aria-hidden="true" className="hero-shade-top pointer-events-none absolute inset-x-0 top-0 h-96 md:h-[30rem]" />}
        </div>
      </div>
      {full && <ScrollCue section={sectionRef} />}
    </section>
  )
}
