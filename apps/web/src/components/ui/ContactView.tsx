import { useEffect, useRef, type ReactNode, type SyntheticEvent } from 'react'
import { MessageCircle, Navigation } from 'lucide-react'
import altar800Avif from '../../assets/contact-altar-800.avif'
import altar800 from '../../assets/contact-altar-800.webp'
import altar1280Avif from '../../assets/contact-altar-1280.avif'
import altar1280 from '../../assets/contact-altar-1280.webp'
import altar1920Avif from '../../assets/contact-altar-1920.avif'
import altar1920 from '../../assets/contact-altar-1920.webp'
import { useSiteInfo } from '../../hooks/useSiteInfo'
import { delay } from '../../lib/motion'
import { parkingDirectionsUrl, splitTransit } from '../../lib/public-content/travel'
import { socialLinks } from '../../lib/socialLinks'
import Address from './Address'
import NewWindowHint from './NewWindowHint'
import SocialIcon from './SocialIcon'

/** 照片寬度：平板以上佔畫面右側 70%，手機滿版（見 index.css 的 .contact-hero-photo） */
const PHOTO_SIZES = '(min-width: 48rem) 70vw, 100vw'

/**
 * 側光神壇照（宮方影片 F4X50116.MOV 第 124 格，約 4.1 秒：右側兩尊神像都完整入鏡）；刻意不用首頁的神壇正面照，避免兩頁重複。
 * 寬螢幕上下會裁切，焦點偏上，保留神像的頭冠；平板左右會裁切，焦點偏右，不切到右側神像的臉。
 * 下載完才從深色底慢慢亮起、由略大收到定位（見 index.css 的 .contact-photo）；載入失敗也要顯示，才看得到替代文字。
 */
function AltarPhoto({ alt }: { alt: string }) {
  const imgRef = useRef<HTMLImageElement>(null)

  // SSR 輸出的照片可能在 hydration 前就已下載完，收不到 onLoad，掛載後補判一次
  useEffect(() => {
    const img = imgRef.current
    if (img?.complete) img.dataset.loaded = 'true'
  }, [])

  const show = (event: SyntheticEvent<HTMLImageElement>) => {
    event.currentTarget.dataset.loaded = 'true'
  }

  return (
    <picture>
      <source type="image/avif" srcSet={`${altar800Avif} 800w, ${altar1280Avif} 1280w, ${altar1920Avif} 1920w`} sizes={PHOTO_SIZES} />
      <img
        ref={imgRef}
        src={altar1280}
        srcSet={`${altar800} 800w, ${altar1280} 1280w, ${altar1920} 1920w`}
        sizes={PHOTO_SIZES}
        width={1920}
        height={1080}
        alt={alt}
        fetchPriority="high"
        className="contact-photo h-full w-full object-cover object-[75%_50%] md:object-[80%_20%]"
        onLoad={show}
        onError={show}
      />
    </picture>
  )
}

/** 交通方式的一項：朱紅直書小標與內容隔一條金線，兩邊都上下置中 */
function TravelItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-20 grid-cols-[auto_1fr] gap-3.5 md:gap-6">
      <dt className="flex items-center border-r border-gold pr-3 md:pr-4">
        {/* 直書的字距加在每個字後面，上方補回一個字距，兩個字才會落在正中間 */}
        <span className="vertical pt-[0.3em] font-serif text-xl leading-none font-semibold tracking-[0.3em] text-vermilion">{label}</span>
      </dt>
      <dd className="min-w-0 self-center">{children}</dd>
    </div>
  )
}

/** 一項的重點文字；窄螢幕只在標點後換行 */
function Main({ children }: { children: string }) {
  return (
    <p className="font-serif text-xl leading-normal tracking-[0.07em] md:text-2xl">
      {children.split(/(?<=[，。；])/).map((part, index) => (
        <span key={index} className="inline-block">
          {part}
        </span>
      ))}
    </p>
  )
}

/**
 * 聯絡交通內容；官網聯絡頁與網站設定草稿預覽共用。
 * 電話、LINE、地址、地圖、交通與社群都由同一份網站設定衍生，修改後不會遺留舊值；
 * 沒有填的項目（停車、捷運、社群）不顯示，不放「尚未公布」之類的文字。
 */
export default function ContactView() {
  const contact = useSiteInfo()
  const transit = contact.mrt ? splitTransit(contact.mrt) : null
  const parkingUrl = contact.parking ? parkingDirectionsUrl(contact.parking, contact.addressLine1) : null
  const socials = socialLinks(contact.instagramAccounts, contact.facebookAccounts)

  return (
    <>
      <section aria-labelledby="contact-title" className="contact-hero">
        <div className="contact-hero-photo">
          <AltarPhoto alt={`${contact.templeName}的神壇`} />
        </div>
        <div className="wrap relative pt-5 pb-10 md:py-12">
          <h1 id="contact-title" className="hero-rise text-xl leading-snug tracking-[0.32em] text-(color:--contact-gold)">
            聯絡交通
          </h1>
          <div className="hero-rise mt-3 md:mt-4.5" style={delay(100)}>
            <Address className="text-[clamp(1.875rem,9.4vw,2.35rem)] md:text-[3.1rem]" floorClassName="border-(--contact-gold) text-(color:--contact-gold)" />
          </div>
          <div className="hero-rise mt-6" style={delay(200)}>
            <a
              href={contact.phoneHref}
              className="-my-1.5 inline-block py-1.5 font-serif text-[1.75rem] leading-tight tracking-[0.06em] underline decoration-gold decoration-1 underline-offset-[0.35em] transition-colors hover:text-(color:--contact-gold)"
            >
              {contact.phoneDisplay}
            </a>
            <p className="mt-4 text-paper/85">
              {contact.openingHours ? `開放時間：${contact.openingHours}` : '參訪前，請先來電或用 LINE 約時間。'}
            </p>
          </div>
          <div className="hero-rise mt-6 flex flex-wrap gap-3 md:mt-7" style={delay(300)}>
            <a href={contact.mapsDirectionsUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary w-full md:w-auto md:min-w-44">
              <Navigation size={18} aria-hidden="true" />
              開始導航
              <NewWindowHint />
            </a>
            {/* 手機右下角已有固定的 LINE 按鈕，這裡不重複 */}
            <a
              href={contact.lineUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn hidden min-w-44 border-paper/70 text-paper hover:bg-paper hover:text-ink md:inline-flex"
            >
              <MessageCircle size={19} aria-hidden="true" />
              LINE 諮詢
              <NewWindowHint />
            </a>
          </div>
        </div>
      </section>

      <section aria-labelledby="travel-title" className="wrap grid grid-cols-1 gap-8 pt-12 md:pt-20 md:pb-22 lg:grid-cols-[29rem_minmax(0,1fr)] lg:gap-14">
        <div>
          <h2 id="travel-title" className="text-2xl tracking-[0.12em] md:text-[2rem]">
            交通方式
          </h2>
          <dl className="mt-6 flex flex-col gap-6 md:mt-8 md:gap-7">
            {contact.parking && (
              <TravelItem label="開車">
                <Main>{contact.parking}</Main>
                {parkingUrl && (
                  <a href={parkingUrl} target="_blank" rel="noopener noreferrer" className="text-link">
                    導航到停車場
                    <NewWindowHint />
                  </a>
                )}
              </TravelItem>
            )}
            {transit && (
              <TravelItem label="捷運">
                <Main>{transit.route}</Main>
                {transit.line && <p className="mt-0.5 text-ink-soft">{transit.line}</p>}
              </TravelItem>
            )}
            <TravelItem label="抵達">
              <Main>{contact.floor ? `請按門鈴，上${contact.floor}` : '請按門鈴'}</Main>
              <p className="mt-0.5 text-ink-soft">門牌是{contact.addressLine2}</p>
            </TravelItem>
            {socials.length > 0 && (
              <TravelItem label="社群">
                <ul className="flex flex-wrap gap-x-5 gap-y-4 md:gap-x-7">
                  {socials.map((link, index) => (
                    <li key={`${link.platform}-${index}`}>
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex flex-col items-center gap-1.5 text-center transition-colors hover:text-vermilion"
                      >
                        <span className="grid size-12 place-items-center rounded-full border border-gold transition-colors group-hover:border-vermilion">
                          <SocialIcon platform={link.platform} />
                        </span>
                        <span className="flex flex-col">
                          <span className="text-[0.8125rem] leading-snug tracking-[0.04em] text-ink-muted">{link.name}</span>
                          {link.detail && <span className="text-[0.9375rem] leading-snug tracking-[0.08em]">{link.detail}</span>}
                        </span>
                        <NewWindowHint />
                      </a>
                    </li>
                  ))}
                </ul>
              </TravelItem>
            )}
          </dl>
        </div>
        <div className="-mx-5 h-72 bg-paper-3 md:mx-0 md:h-96 lg:h-auto lg:min-h-[27rem]">
          <iframe
            title={`${contact.templeName}位置地圖`}
            src={contact.mapsEmbedUrl}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="block h-full w-full border-0"
          />
        </div>
      </section>
    </>
  )
}
